"""Build the single-file Windows installer from the tested workspace files."""
import base64
import hashlib
import io
import json
from pathlib import Path
import zipfile

OUTPUT = Path(__file__).resolve().parent
SOURCE = OUTPUT.parent / "smz"
installer = (OUTPUT / "tech-voicee-installer.py").read_text(encoding="utf-8")
modules = ("transcriber.mjs", "transcriber-http.mjs", "transcriber-view.mjs", "voicee-formats.mjs", "transcriber.js")


def line(text, needle):
    matches = [line for line in text.splitlines(keepends=True) if needle in line]
    if len(matches) != 1:
        raise ValueError(f"Expected one line containing {needle}")
    return matches[0]


server, view, panel, css = [
    (SOURCE / name).read_text(encoding="utf-8") for name in ("server.mjs", "view.mjs", "panel.mjs", "style.css")
]
def add_after(text, anchor, block):
    return [line(text, anchor), line(text, anchor) + block]


def undo_line(text, needle, new, old=""):
    after = line(text, needle)
    if after.count(new) != 1:
        raise ValueError(f"Unexpected source line: {needle}")
    return [after.replace(new, old), after]


route_start = server.index("      if(isTranscriber) {\n")
route_end = server.index("      if(req.method==='GET'&&requestedUrl.pathname==='/launches')", route_start)
launch_old = "          return reply(status,panelLinks(render(working,currentUser,new URLSearchParams(),'',Boolean(currentPreview),undefined,{html}),currentUser));\n"
launch_after = """          return reply(status,panelLinks(render(working,currentUser,new URLSearchParams(),'',Boolean(currentPreview),undefined,{
            html,path:'/launches/',script:'/smz/launches.js'
          }),currentUser));
"""
panel_import = line(server, "import {allowedTab")
queue_import = line(server, "import {queueClubMonth")
voicee_imports = line(server, "import {tickTranscriber") + line(server, "import {serveTranscriber")
inline_launch_script = """      if(req.method==='GET' && path===prefix+'/launches.js') return reply(200,launchBrowserScript,'text/javascript; charset=utf-8');\n"""
voicee_script = line(server, "path===prefix+'/transcriber.js'")
patches = {
    "server.mjs": [
        [panel_import.replace("canTranscribe,", ""), panel_import],
        [queue_import, voicee_imports + queue_import],
        add_after(server, "const isLaunch=launchPath", line(server, "const isTranscriber=")),
        undo_line(server, "if(isLaunch||isTranscriber)", "isLaunch||isTranscriber", "isLaunch"),
        [
            add_after(server, "path===prefix+'/launches.js'", voicee_script),
            [inline_launch_script, inline_launch_script + voicee_script],
        ],
        add_after(server, "server.listen(port,host", line(server, "void tickTranscriber()") + line(server, "setInterval(tickTranscriber")),
        [line(server, "requestedUrl.pathname==='/launches')"), server[route_start:route_end] + line(server, "requestedUrl.pathname==='/launches')")],
        [launch_old, launch_after],
    ],
    "view.mjs": [
        undo_line(view, "export function render(", "servicePage", "launchPage"),
        [line(view, "else if(servicePage) html=").replace("servicePage", "launchPage"), line(view, "else if(servicePage) html=")],
        undo_line(view, "servicePage?.title", "'+esc(servicePage?.title||'Рабочая панель')+'", "Рабочая панель"),
        undo_line(view, "servicePage?.path===path", "servicePage?.path===path", "launchPage&&path==='/launches/'"),
        ["""    (launchPage?'<script defer src="/smz/launches.js"></script>':'')+\n""", line(view, "servicePage?.script")],
    ],
    "panel.mjs": [
        ["export function services(user) {\n", line(panel, "export const canTranscribe=") + "export function services(user) {\n"],
        add_after(panel, "user.requestsRole?[", line(panel, "...(canTranscribe(user)?")),
        [line(panel, "return panelPath(url.pathname)").replace("url.pathname==='/transcriber/'", "url.pathname==='/requests/'"),
         line(panel, "url.searchParams.delete('fragment')") + line(panel, "return panelPath(url.pathname)")],
    ],
    "style.css": [
        [line(css, ".expense-action{display:block"), line(css, ".expense-action{display:block") + css[css.index("\n.transcriber{"):]]
    ],
}
for name, current in zip(patches, (server, view, panel, css)):
    baseline = current
    local_edits = [edit if isinstance(edit[0], str) else edit[0] for edit in patches[name]]
    for before, after in reversed(local_edits):
        if baseline.count(after) != 1:
            raise ValueError(f"New anchor did not match exactly in {name}")
        baseline = baseline.replace(after, before, 1)
    patched = baseline
    for before, after in local_edits:
        if patched.count(before) != 1:
            raise ValueError(f"Old anchor did not match exactly in {name}")
        patched = patched.replace(before, after, 1)
    if patched != current:
        raise ValueError(f"Round trip failed for {name}")
    compile(installer, "tech-voicee-installer.py", "exec")

files = {name: (SOURCE / name).read_bytes() for name in modules}
files["patches.json"] = json.dumps(patches, ensure_ascii=False).encode()
access_update = {
    "from": {"release": "02a2da18682b40346ecdc281b97458a66e2f84ef3686534c9670c6a52643f6ab"},
    "edits": {
        "server.mjs": [["    if(get('manageTranscriber')==='1') member.transcriberAccess=get('transcriber')==='on';\n", ""]],
        "view.mjs": [
            ["import {services,canFinance,canTraffic,canAnalytics,canTranscribe} from './panel.mjs';\n",
             line(view, "import {services,canFinance")],
            ["      hidden('manageTranscriber','1')+check('Транскрибатор','transcriber',canTranscribe(person))+\n", ""],
        ],
        "panel.mjs": [[
            "export const canTranscribe=user=>Boolean(user?.active&&!user.testRun&&(user.transcriberAccess||user.canPreview));\n",
            line(panel, "export const canTranscribe="),
        ]],
    },
}
files["access-update.json"] = json.dumps(access_update, ensure_ascii=False).encode()
release = hashlib.sha256(b"".join(files.values())).hexdigest()
files["release.json"] = json.dumps({"release": release}).encode()
packet = io.BytesIO()
with zipfile.ZipFile(packet, "w", zipfile.ZIP_DEFLATED) as archive:
    for name, data in files.items():
        archive.writestr(name, data)
encode = lambda data: base64.b64encode(data).decode("ascii")
script = r"""
param(
    [string]$Server = 'root@192.0.2.10',
    [string]$KeyPath = 'C:\Users\Mi\.codex\visualizations\2026\12\09\00000000-0000-4000-8000-000000000001\voicee-key.txt'
)
$ErrorActionPreference = 'Stop'
if ($Server -notmatch '^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$') { throw 'Expected an SSH destination such as root@server.' }
$voiceeInstaller = '__INSTALLER__'
$voiceeRelease = '__RELEASE__'
$voiceeKey = (Get-Content -Raw -LiteralPath $KeyPath).Trim()
if ($voiceeKey -notmatch '^[!-~]{8,512}$') { throw 'The key file must contain only one Voicee API key.' }
try {
    $voiceePacket = @{
        release = $voiceeRelease
        key = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($voiceeKey))
    } | ConvertTo-Json -Compress
    $voiceeRemote = "python3 -c 'import base64,sys; exec(base64.b64decode(sys.argv[1]))' $voiceeInstaller"
    $voiceePacket | ssh -T -o StrictHostKeyChecking=yes $Server $voiceeRemote
    if ($LASTEXITCODE -ne 0) { throw 'Voicee installation did not complete. See the SSH output above.' }
} finally {
    Remove-Variable voiceeKey,voiceePacket -ErrorAction SilentlyContinue
}
"""
rendered = script.replace("__INSTALLER__", encode(installer.encode())).replace("__RELEASE__", encode(packet.getvalue()))
(OUTPUT / "install-tech-voicee.ps1").write_text(rendered.lstrip(), encoding="utf-8-sig")
print("Installer written. Integration patch round trip passed for four live files.")
