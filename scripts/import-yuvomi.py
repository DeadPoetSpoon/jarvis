#!/usr/bin/env python3
"""Run on the Pi against a private offline snapshot, never a live application."""
import argparse
import calendar
import datetime as dt
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from zoneinfo import ZoneInfo

TODAY=dt.datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat()
def cents(value):
    return int((Decimal(str(value or 0))*100).quantize(Decimal('1'),rounding=ROUND_HALF_UP))

def require(test,reason):
    if not test:
        raise ValueError(reason)

def due(month,offset,day):
    y,m=map(int,month.split('-'))
    dy,m=divmod(m-1+offset,12)
    return dt.date(y+dy,m+1,min(day,calendar.monthrange(y+dy,m+1)[1])).isoformat()

def read(uid):
    source=Path(__file__).with_name("yuvomi-read.mjs").read_bytes()
    proc=subprocess.run(['docker','exec','-i','-w','/app','yuvomi','node','--input-type=module','-',str(uid)],input=source,stdout=subprocess.PIPE,check=True)
    return json.loads(proc.stdout,parse_float=Decimal)

def migrate(c,d,uid):
    source=f'yuvomi:{uid}'
    def one(q,*args):
        return c.execute(q,args).fetchone()[0]
    if one('SELECT count(*) FROM import_batches WHERE source=?',source):
        return {'already_imported':True}
    def insert(table,**payload):
        return c.execute(f"INSERT INTO {table} ({','.join(payload)}) VALUES ({','.join('?' for _ in payload)})",list(payload.values())).lastrowid
    batch=insert('import_batches',source=source)
    def link(table,key,target,row):
        insert('import_mappings',batch=batch,source_table=table,source_id=str(key),target_table=target,target_id=row)
        return row

    report={key:len(val) for key,val in d.items()}
    cats={}
    for key,table,prefix,scope in [('taskcats','task_categories','t','planner'),('categories','budget_categories','c','finance'),('subcats','budget_subcategories','s','finance')]:
        for cat in d[key]:
            parent=cats.get(('c',cat.get('category_key')))
            require(key!='subcats' or parent,'missing category parent')
            label=cat['label'] or cat['key']
            name=label
            idx=1
            while one('select count(*) from categories where name=?',name):
                idx+=1
                name=f'{label} · {idx}'
            color=['#5364af','#2e8b80','#c46d46','#ab5c90','#7b72b4','#36819d'][len(cats)%6]
            cid=insert('categories',name=name,scope=scope,parent=parent,color=color,position=cat['sort_order'] or 0)
            cats[prefix,cat['key']]=link(table,cat['key'],'categories',cid)
    tasks={t['id']:t for t in d['tasks']}
    done={v['task_id']:v for v in d['done']}
    children={}
    groups={}
    for t in tasks.values():
        parent=t['parent_task_id']
        if parent is not None:
            require(parent in tasks,'missing parent')
            children.setdefault(parent,[]).append(t)
            continue
        anchor=t
        seen=set()
        while anchor['recurrence_origin_id']:
            require(anchor['id'] not in seen,'task cycle')
            seen.add(anchor['id'])
            anchor=tasks[anchor['recurrence_origin_id']]
        groups.setdefault(anchor['id'],[]).append(t)
    def subs(t):
        return sorted(children.get(t['id'],[]),key=lambda v:(v['sort_order'] or 0,v['id']))
    report['series']=len(groups)
    report['active']=0
    for group in groups.values():
        group.sort(key=lambda t:(t['status']=='open',t['id']))
        require(sum(t['status']=='open' for t in group)<=1,'ambiguous task chain')
        last=group[-1]
        active=last['status']=='open' and not last['archived_at']
        report['active']+=int(active)
        start=last['due_date'] or last['start_date'] or TODAY
        importance,urgency={'low':(1,1),'none':(2,2),'medium':(3,2),'high':(4,3),'urgent':(4,4)}[last['priority']]
        tid=insert('tasks',title=last['title'],notes=last['description'] or '',category=cats.get(('t',last['category'])),start=start,
            due=start+'T'+(last['due_time'] or '23:59') if last['due_date'] else None,importance=importance,urgency=urgency,original_priority=last['priority'],
            mode='archived' if last['archived_at'] or (not active and last['is_recurring']) else 'active',through=TODAY if start<=TODAY else None)
        rule=dict(x.split('=',1) for x in (last['recurrence_rule'] or '').split(';') if '=' in x)
        freq=rule.get('FREQ','ONCE')
        interval=int(rule.get('INTERVAL',1))
        day=dt.date.fromisoformat(start)
        kind={'ONCE':'once','DAILY':'daily' if interval==1 else 'interval','WEEKLY':'weekly','MONTHLY':'monthly'}[freq]
        mask=1<<day.weekday()
        if rule.get('BYDAY'):
            mask=sum(1<<['MO','TU','WE','TH','FR','SA','SU'].index(x) for x in rule['BYDAY'].split(','))
        relative=last['recurrence_from_completion']
        insert('task_recurrences',task=tid,kind=kind,step=interval,weekdays=mask,from_completion=relative,next_day=start if relative else None)
        for i,s in enumerate(subs(last)):
            insert('subtasks',task=tid,position=i,title=s['title'],done=int(s['status']=='done'))
        for item in group:
            completion=done.get(item['id'])
            require((item['status']=='done')==bool(completion),'completion mismatch')
            snap=json.dumps({'title':item['title'],'description':item['description'],'priority':item['priority'],'start':item['start_date'],'due_time':item['due_time'],'category':item['category'],'rule':item['recurrence_rule'],'subtasks':subs(item)},ensure_ascii=False)
            if completion or start<=TODAY:
                oid=insert('task_occurrences',task=tid,day=item['due_date'] or start,status=item['status'],snapshot=snap,source_id=item['id'],changed=completion['completed_at'] if completion else dt.datetime.now(dt.timezone.utc).isoformat())
                link('tasks',item['id'],'task_occurrences',oid)
                if completion:link('task_completions',completion['id'],'task_occurrences',oid)
            else:link('tasks',item['id'],'tasks',tid)
            for sub in subs(item):
                link('tasks',sub['id'],'tasks',tid)
    for ev in d['events']:
        all_day=ev['all_day']
        require(ev['recurrence_rule'] in (None,'FREQ=YEARLY;INTERVAL=1'),'unknown event recurrence')
        start=ev['start_datetime']
        end=ev['end_datetime']
        if all_day:
            end=(end or start)[:10]+'T23:59'
            start=start[:10]+'T00:00'
        require(end and end>start,'invalid calendar event')
        eid=insert('events',title=ev['title'],notes='\n'.join(filter(None,[ev['description'],ev['location']])),start=start,finish=end,all_day=all_day,yearly=int(bool(ev['recurrence_rule'])))
        link('calendar_events',ev['id'],'events',eid)

    accounts={}
    expected={}
    for a in d['accounts']:
        require(a['currency'] in ('CNY',None),'unsupported currency')
        color=a['color'] or ''
        aid=insert('accounts',name=a['name'],kind=a['type'],opening=cents(a['starting_balance']),archived=a['archived'],credit_limit=cents(a['credit_limit']),color=color if re.fullmatch('#[a-fA-F0-9]{6}',color) else '#5364af')
        accounts[a['id']]=link('budget_accounts',a['id'],'accounts',aid)
        expected[aid]=cents(a['starting_balance'])
    if any(e['account_id'] is None for e in d['entries']):
        accounts[None]=insert('accounts',name='待归类',kind='unassigned')
        expected[accounts[None]]=0
    loans={}
    for l in d['loans']:
        require(l['currency'] in ('CNY',None),'unsupported currency')
        plan=l['plan']
        first=due(l['start_month'],0,l['due_day'] or 1)
        lid=insert('loans',title=l['title'],party=l['borrower'],direction=l['direction'],account=accounts[l['account_id']],principal=cents(l['principal']),start=l['start_month']+'-01',first_day=first,mode=l['interest_mode'],rate=cents(l['fixed_rate']),periods=plan['totalMonths'],payment=cents(plan['monthlyPayment']),notes=l['notes'] or '',terms=json.dumps({k:v for k,v in l.items() if k!='plan'},default=str))
        loans[l['id']]=link('budget_loans',l['id'],'loans',lid)
        balance=cents(l['principal'])
        for i in plan['schedule']:
            rest=cents(i['balance'])
            require(abs((balance-rest)-cents(i['principal']))<=1,'unexpected installment rounding')
            insert('loan_installments',loan=lid,seq=i['n'],day=due(l['start_month'],i['n']-1,l['due_day'] or 1),principal=balance-rest,interest=cents(i['interest'])+cents(i['principal'])-(balance-rest),balance=rest)
            balance=rest
        require(balance==0,'loan schedule mismatch')
        c.execute("INSERT INTO original_installments SELECT i.*,l.rate,l.payment FROM loan_installments i JOIN loans l ON l.id=i.loan WHERE i.loan=?",(lid,))
    entries={e['id']:e for e in d['entries']}
    def category(e):
        return cats.get(('s',e['subcategory'])) or cats.get(('c',e['category']))
    subs_by_entry={}
    for s in d['subs']:
        require(s['currency']=='CNY','subscription currency')
        entry=entries[s['budget_entry_id']]
        require(entry['date']==s['next_payment_date'] and cents(entry['amount'])==-cents(s['amount']),'subscription forecast differs')
        sid=insert('subscriptions',title=s['name'],account=accounts[s['account_id']],amount=cents(s['amount']),category=category(entry),
            cycle={'monthly':1,'yearly':12,'quarterly':3}[s['billing_cycle']]*s['cycle_interval'],anchor=int(s['next_payment_date'][-2:]),next_day=s['next_payment_date'],remind=s['reminder_days'] or 0,
            until_day=s['end_date'],remaining=(s['occurrence_count']-s['occurrences_done']) if s['occurrence_count'] else None,state='active' if s['enabled'] else 'paused',website=s['website_url'] or '',notes='\n'.join(filter(None,[s['description'],s['notes']])))
        subs_by_entry[entry['id']]=link('budget_subscriptions',s['id'],'subscriptions',sid)
        link('budget_entries',entry['id'],'subscriptions',sid)
    pays={p['budget_entry_id']:p for p in d['payments']}
    transfer_count=income=expense=pending=predicted=0
    for key,e in entries.items():
        amount=cents(e['amount'])
        account=accounts[e['account_id']]
        require(not e['is_recurring'] and not e['recurrence_virtual'] and amount,'unexpected source entry')
        if key in subs_by_entry:
            predicted+=abs(amount)
            continue
        future=int(e['is_pending'] or e['date']>TODAY)
        if not future:expected[account]+=amount
        else:
            pending+=1
            predicted+=abs(amount)
        kind='income' if amount>0 else 'expense'
        dest=lid=seq=None
        interest=0
        if e['transfer_entry_id']:
            other=entries[e['transfer_entry_id']]
            require(other['transfer_entry_id']==key and cents(other['amount'])==-amount and other['date']==e['date'] and not future,'broken transfer')
            if amount>0:continue
            kind='transfer'
            transfer_count+=1
            dest=accounts[other['account_id']]
        elif key in pays:
            p=pays[key]
            lid=loans[p['loan_id']]
            seq=p['installment_number']
            kind='repay' if amount<0 else 'collect'
            principal,interest=c.execute('SELECT principal,interest FROM loan_installments WHERE loan=? AND seq=?',(lid,seq)).fetchone()
            require(abs(amount)==cents(p['amount']) and abs(principal+interest-abs(amount))<=1 and not future,'repayment differs from plan')
            interest=abs(amount)-principal
            c.execute('UPDATE loans SET category=? WHERE id=?',(category(e),lid))
        if not future and kind!='transfer':
            if amount>0:income+=interest if lid else amount
            else:expense+=interest if lid else -amount
        tid=insert('transactions',kind=kind,title=e['title'] or '未命名',day=e['date'],account=account,destination=dest,amount=abs(amount),category=category(e),pending=future,loan=lid,seq=seq,interest=interest)
        link('budget_entries',key,'transactions',tid)
        if dest:link('budget_entries',other['id'],'transactions',tid)
        if lid:link('budget_loan_payments',p['id'],'loan_payments',insert('loan_payments',loan=lid,seq=seq,entry=tid))
    for lid in loans.values():
        total=one('select principal from loans where id=?',lid)
        paid=one('select coalesce(sum(amount-interest),0) from transactions where loan=?',lid)
        rest=one('select coalesce(sum(principal),0) from loan_installments i where loan=? and not exists(select 1 from loan_payments p where p.loan=i.loan and p.seq=i.seq)',lid)
        require(total-paid==rest,'principal mismatch')
    limits=[p for p in d['plans'] if p['category']!='__savings__']
    month=TODAY[:7]
    insert('budgets',month=month,total=sum(cents(p['amount']) for p in limits))
    for p in d['plans']:
        table='savings_goals' if p['category']=='__savings__' else 'budget_limits'
        args={} if table=='savings_goals' else {'category':cats['c',p['category']]}
        link('budget_plans',p['category'],table,insert(table,month=month,amount=cents(p['amount']),**args))
    require(all(one('select balance from account_totals where id=?',a)==v for a,v in expected.items()),'account mismatch')
    for table,key in [('budget_entries','entries'),('tasks','tasks'),('task_completions','done'),('budget_loan_payments','payments'),('calendar_events','events')]:
        require(one('select count(*) from import_mappings where batch=? and source_table=?',batch,table)==len(d[key]),'mapping mismatch')
    imported="id IN (SELECT target_id FROM import_mappings WHERE batch=? AND target_table='transactions')"
    actual=c.execute(f'SELECT sum(max(flow,0)),sum(max(-flow,0)),sum(kind="transfer") FROM ledger WHERE pending=0 AND {imported}',(batch,)).fetchone()
    require(tuple(actual)==(income,expense,transfer_count),'flow mismatch')
    require(predicted==one(f'SELECT coalesce(sum(amount),0) FROM transactions WHERE pending=1 AND {imported}',batch)+one("select coalesce(sum(amount),0) from subscriptions where id in (select target_id from import_mappings where batch=? and source_table='budget_subscriptions')",batch),'pending mismatch')
    report.update(transfers=transfer_count,scheduled=pending+len(d['subs']),reconciled=True)
    c.execute('UPDATE import_batches SET report=? WHERE id=?',(json.dumps(report),batch))
    return report

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('database',type=Path)
    parser.add_argument('--uid',type=int,required=True)
    parser.add_argument('--commit',action='store_true')
    args=parser.parse_args()
    require(args.database.is_file(),'database missing')
    data=read(args.uid)
    with sqlite3.connect(args.database) as conn:
        conn.execute('PRAGMA foreign_keys=ON')
        conn.execute('BEGIN IMMEDIATE')
        report=migrate(conn,data,args.uid)
        require(conn.execute('pragma integrity_check').fetchone()[0]=='ok','integrity')
        require(not conn.execute('pragma foreign_key_check').fetchall(),'foreign key')
        if not args.commit:conn.rollback()
        print(json.dumps(report))
