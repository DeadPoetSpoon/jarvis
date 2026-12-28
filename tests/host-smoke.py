"""Isolated replacement/rollback test with local images, no registry or existing services."""
import json
import os
import runpy
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as folder:
    base = os.environ.get("TEST_BASE", "alpine:3.22")
    os.environ["HOME"] = folder
    h = runpy.run_path(str(root/"scripts/jarvis-host"))
    h["ROOT"].mkdir(parents=True)
    docker = h["docker"]
    inspect = h["inspect"]
    actions=[]
    updates=h["dispatch"].__globals__
    def pause(name):
        assert inspect(name)["State"]["Running"]
        actions.append(("drain",name))
        return True
    def resume(name):
        assert inspect(name)["State"]["Running"]
        actions.append(("advertise",name))
    updates.update(drain=pause, advertise=resume)
    project = "jtest" + uuid4().hex[:8]
    path = Path(folder) / "compose.yml"
    image = project + ":latest"
    compose = ["compose", "-p", project, "-f", str(path)]
    old, good, bad = [project+":"+tag for tag in ("old", "good", "bad")]
    try:
        for tag in (old,good,bad):
            (Path(folder)/"Dockerfile").write_text(f'FROM {base}\nLABEL test={tag}\nUSER 0\nENTRYPOINT ["/bin/sh","-c"]\nCMD ["'+("exit 1" if tag==bad else "sleep 600")+'"]\n')
            docker("build", "-q", "-t", tag, folder,timeout=80)
        for kind in ("run","compose"):
            name = project + kind
            docker("tag",old,image)
            if kind=="run":
                docker("run","-d","--name",name,image)
                cfg={"kind":"run","args":[]}
            else:
                path.write_text(f"services:\n  sample:\n    image: {image}\n    container_name: {name}\n")
                docker(*compose,"up","-d","--pull","never")
                cfg={"kind":"compose","file":str(path),"service":"sample"}
            h["register"](name,cfg)
            for tag in (good,bad):
                docker("tag",tag,image)
                sha=docker("image","inspect","--format","{{.Id}}",image)
                (h["ROOT"]/(name+".pending")).write_text(sha)
                try:
                    h["dispatch"](["update",name])
                    assert tag==good
                except h["Problem"] as e:
                    assert tag==bad and "已恢复" in str(e),str(e)
                assert inspect(name)["State"]["Running"]
                assert inspect(name)["Image"]==docker("image","inspect","--format","{{.Id}}",good)
                assert actions==[("drain",name),("advertise",name)]
                actions.clear()
                print(kind,tag,"passed",flush=True)
            if kind=="run":
                docker("rm","-f",name)
    finally:
        import subprocess
        subprocess.run(["docker",*compose,"down"],check=False)
        subprocess.run(["docker","rm","-f",project+"run"],check=False)
        subprocess.run(["docker","image","rm",image,old,good,bad],check=False)
