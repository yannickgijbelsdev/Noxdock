"""Real Windows: run the installer, let the background program print, look at the PDF that comes out."""
import os, sys, time, threading, subprocess, io, glob
from pathlib import Path
B = Path.cwd()/"backend"; sys.path[:0] = [str(B), str(B/"tests")]
os.environ["NOXDOCK_NO_VPN"]="1"; os.environ["NOXDOCK_PUBLIC_URL"]="http://localhost:8001"
import conftest, core, server, printing, clock, uvicorn, httpx, asyncio
async def yes(_): return True
clock.clocked_in = yes
from test_noxdock import setup_owner
import test_noxdock
from fastapi.testclient import TestClient
threading.Thread(target=lambda: uvicorn.run(server.app, port=8001, log_level="warning"), daemon=True).start()
time.sleep(4)
c = setup_owner()          # same in-memory database, other event loop
out = Path(r"C:\out"); out.mkdir(exist_ok=True)
st = c.post("/api/print/stations", json={"name": "Runner"}).json()
cmd = out/"Noxdock Print.cmd"; cmd.write_bytes(st["installer"].encode("ascii"))
r = subprocess.run(["cmd","/c",str(cmd)], input="\n", capture_output=True, text=True, timeout=120)
print(r.stdout, r.stderr)
time.sleep(8)
s = c.get("/api/print/setup").json()["stations"][0]
print("online", s["online"], s["host"], [(x["name"],x["port"]) for x in s["found"]])
print(subprocess.run(["reg","query",r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run"],capture_output=True,text=True).stdout)
name = "Test é printer"
p = c.post("/api/print/printers", json={"station_id": st["id"], "system_name": name, "name": "PDF"}).json(); print(p)
from PIL import Image, ImageDraw
def page(mm):
    w,h=[int(x/25.4*150) for x in mm]; im=Image.new("RGB",(w,h),"white"); d=ImageDraw.Draw(im); k=int(150/2.54)
    d.rectangle([k,k,w-k,h-k],outline="blue",width=6); d.text((w//2,h//2),f"{mm[0]}x{mm[1]}",fill="black",anchor="mm",font_size=40); return im
a,*rest=[page(m) for m in [(210,297),(297,210),(400,600),(100,62)]]
b=io.BytesIO(); a.save(b,"PDF",resolution=150,save_all=True,append_images=rest)
target = out/"o.pdf"
def wait(j):
    for _ in range(60):
        x=next(y for y in c.get("/api/print/jobs").json()["jobs"] if y["id"]==j["id"])
        if x["status"] in ("done","failed"): return x
        time.sleep(1)
    return x
t=time.time(); j=c.post("/api/print/upload",files={"file":("Offerte é.pdf",b.getvalue(),"application/pdf")},data={"printer_id":p["id"],"sides":"two"}).json()
print(wait(j), round(time.time()-t,1),"s"); time.sleep(5)
print(target.exists() and target.stat().st_size)
if target.exists(): (out/"result.pdf").write_bytes(target.read_bytes())
subprocess.run(["powershell","-Command",f"Remove-Printer -Name '{name}'"])
j=c.post("/api/print/upload",files={"file":("x.pdf",b.getvalue(),"application/pdf")},data={"printer_id":p["id"]}).json(); print("gone printer:", wait(j) if "id" in j else j)
c.delete(f"/api/print/stations/{st['id']}"); time.sleep(25)
print(subprocess.run(["powershell","-Command","Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | % CommandLine; Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run; dir $env:LOCALAPPDATA\\NoxdockPrint; gc $env:LOCALAPPDATA\\NoxdockPrint\\log.txt"],capture_output=True,text=True).stdout)
import pypdfium2, base64
d=pypdfium2.PdfDocument(str(out/"result.pdf")); ims=[]
for p in d: print("size mm",[round(x/72*25.4) for x in p.get_size()]); ims.append(p.render(scale=0.35).to_pil().convert("RGB"))
o=Image.new("RGB",(sum(i.width+20 for i in ims),max(i.height for i in ims)+20),"gray"); x=10
for i in ims: o.paste(i,(x,10)); x+=i.width+20
b=io.BytesIO(); o.quantize(16).save(b,"PNG"); print("SHEET:"+base64.b64encode(b.getvalue()).decode()); sys.stdout.flush(); os._exit(0)
