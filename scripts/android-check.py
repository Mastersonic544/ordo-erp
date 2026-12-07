"""Exercise the native owner UI on the local Android emulator."""
import pathlib
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = "com.ordo.owner"
SERIAL = re.findall(r"^(emulator-\d+)\s+device", subprocess.check_output(["adb","devices"], text=True), re.M)
if len(SERIAL) != 1:
    raise SystemExit("Connect exactly one booted AVD.")

def adb(*args, binary=False):
    return subprocess.check_output(["adb", "-s", SERIAL[0], *args], text=not binary, timeout=90)

def nodes():
    adb("shell", "uiautomator", "dump", "/data/local/tmp/ordo-ui.xml")
    xml = adb("shell", "cat", "/data/local/tmp/ordo-ui.xml")
    return list(ET.fromstring(xml).iter("node"))

def find(value, wait=50, last=False):
    deadline = time.monotonic() + wait
    while time.monotonic() < deadline:
        entries = nodes()
        for node in (reversed(entries) if last else entries):
            if value in (node.get("text"), node.get("content-desc")):
                return node
        time.sleep(0.5)
    raise AssertionError("Screen entry missing: " + value)

def tap(value, last=False):
    n = find(value, last=last)
    x1,y1,x2,y2 = map(int,re.findall(r"\d+", n.get("bounds")))
    adb("shell","input","tap",str((x1+x2)//2),str((y1+y2)//2))
    time.sleep(0.3)

def enter(value):
    adb("shell","input","text",value.replace(" ", "%s"))

def screenshot(name):
    content = adb("exec-out","screencap","-p",binary=True)
    (ROOT/"docs"/"screenshots"/("android-"+name+".png")).write_bytes(content)

def client(mode,*args):
    return subprocess.check_output(["node","scripts/android-fixture.mjs",mode,*args],cwd=ROOT,text=True).strip()

if "--installed" not in sys.argv:
    adb("install","--no-streaming","-r",str(ROOT/"apps/android/app/build/outputs/apk/debug/app-debug.apk"))
adb("shell","am","force-stop",APP)
adb("shell","am","start","-n",APP+"/.MainActivity")
find("Sign in")
screenshot("sign-in")
tap("Email")
enter("owner@ordo.test")
tap("Password")
enter("Ordo-demo-2026")
adb("shell","input","keyevent","4")
tap("Sign in", last=True)
find("Live")
screenshot("home")
client("seed")
tap("Inbox")
find("Low stock")
screenshot("inbox")
tap("Stock", last=True)
find("Still water 1.5 L")
screenshot("stock")
tap("Ground coffee 250 g")
tap("Start physical count")
tap("Counted quantity")
adb("shell","input","keyevent","123","67","67","67","67","67","67","67")
enter("8")
tap("Reason")
enter("Counted sealed coffee packs")
adb("shell","input","keyevent","4")
tap("Review")
find("Review adjustment")
screenshot("count")
tap("Post adjustment")
find("Count posted.")
print("Native Android sign-in, inventory, and low-stock inbox passed.")
