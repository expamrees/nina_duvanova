"""Add the panel bridge to the inspected requests source without replacing its workflow."""
import hashlib
import pathlib
import re
import sys

path = pathlib.Path(sys.argv[1])
source = path.read_text(encoding="utf-8")
expected = "f9cd09c26fbcd3bdd187d0421917422330e929d74802168c997212a328f0a4da"
if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
    sys.exit("Requests source changed since inventory. No files were patched.")

def replace_once(before, after):
    global source
    if source.count(before) != 1:
        sys.exit("Requests source anchor differs. No files were patched.")
    source = source.replace(before, after, 1)

replace_once("createHash } from 'node:crypto'", "createHash, createHmac, timingSafeEqual } from 'node:crypto'")
replace_once("openAsBlob } from 'node:fs'", "openAsBlob, readFileSync } from 'node:fs'")
source, count = re.subn(r"(?m)^const basePath = .*?$", "const basePath = '/requests'", source)
if count != 1:
    sys.exit("Requests base path not found.")

bridge = """
const panelSecret = JSON.parse(readFileSync(new URL('./panel-requests.local.json',import.meta.url),'utf8')).secret
function panelAuth(req) {
  try {
    const encoded=req.headers['x-panel-identity']
    const signature=req.headers['x-panel-signature']
    if(typeof encoded!=='string'||typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature)) return null
    const expected=createHmac('sha256',panelSecret).update(encoded).digest()
    if(!timingSafeEqual(expected,Buffer.from(signature,'hex'))) return null
    const claim=JSON.parse(Buffer.from(encoded,'base64url').toString())
    if(!Number.isFinite(claim.exp)||claim.exp<Date.now()||claim.exp>Date.now()+60000||claim.method!==req.method||claim.path!==req.url) return null
    if(typeof claim.email!=='string'||!emailOK(claim.email)||typeof claim.name!=='string'||!['agent','lead','admin','tech'].includes(claim.role)) return null
    run('INSERT OR IGNORE INTO users(name,email,role) VALUES(?,?,?)',claim.name,claim.email,claim.role)
    const user=get('SELECT * FROM users WHERE email=? AND active=1',claim.email)
    if(!user) return null
    return {...user,role:claim.role,panelServices:claim.services}
  } catch { return null }
}
"""
replace_once("function auth(req,res) {", bridge + "\nfunction auth(req,res) {\n  return panelAuth(req)\n")
replace_once("  const user = auth(req,res)", """  const user = auth(req,res)
  if(!user&&p!=='/style.css') {
    res.writeHead(401,{'Content-Type':'text/plain; charset=utf-8'})
    return res.end('Войдите через общую панель')
  }""")
old_end = r"""res.end(html.replace(/\b(href|action)="\/(?!\/)/g, '$1="' + basePath + '/'))"""
new_end = r"""const rendered=html.replace(/\b(href|action)="\/(?!\/)/g, '$1="' + basePath + '/')
  const serviceLinks=(user?.panelServices||[]).map(([label,path])=>'<a href="'+esc(path)+'">'+esc(label)+'</a>').join(' ')
  res.end(rendered.replace('<header>','<nav aria-label="Сервисы">'+serviceLinks+'<a href="/account/">Мой пароль</a></nav><header>'))"""
replace_once(old_end, new_end)
path.write_text(source, encoding="utf-8")
