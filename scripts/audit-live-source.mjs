import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dest=path.join(root,'outputs/reports/host-local-code-audit-20261214');fs.mkdirSync(dest,{recursive:true});
const ssh=['-i',path.join(os.homedir(),'.ssh/geme-staging-codex'),'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10','root@103.252.123.8'];
const remote=String.raw`
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const roots=['app','lib','public','src','prisma','scripts','security','content','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','prisma.config.ts','next.config.ts','proxy.ts','tsconfig.json','tsconfig.build.json','Dockerfile','.dockerignore'];
const skip=new Set(['node_modules','.next','dist','generated','.git','.tmp','bin','obj']);
const text=new Set(['.ts','.tsx','.js','.mjs','.cjs','.css','.scss','.json','.yaml','.yml','.svg','.md','.sql','.prisma','.cs','.csproj','.html','.xml','.txt']);
const result=[];
function walk(rel){const full=path.join('/app',rel);if(!fs.existsSync(full))return;const s=fs.lstatSync(full);if(s.isSymbolicLink())return;if(s.isDirectory()){if(skip.has(path.basename(rel)))return;for(const key of fs.readdirSync(full))walk(path.join(rel,key));return;}if(!s.isFile()||/\.env(?:\.|$)|client_secret|credential|\.pem$|\.key$|\.log$|\.tsbuildinfo$|\.map$|next-env\.d\.ts$/.test(rel))return;const b=fs.readFileSync(full);const normalized=text.has(path.extname(rel))?Buffer.from(b.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')):b;result.push({path:rel.replace(/\\/g,'/'),size:s.size,sha256:crypto.createHash('sha256').update(normalized).digest('hex')});}
for(const root of roots)walk(root);console.log(JSON.stringify(result));
`;
const text=new Set(['.ts','.tsx','.js','.mjs','.cjs','.css','.scss','.json','.yaml','.yml','.svg','.md','.sql','.prisma','.cs','.csproj','.html','.xml','.txt']);
const targets=[['api','geme-staging-api-1','outputs/geme-api'],['admin-dashboard','geme-staging-admin-dashboard-1','outputs/geme-admin'],['admin-subdomain','geme-staging-admin-1','outputs/geme-admin'],['storefront','geme-staging-storefront-1','outputs/geme']];
const differences=[];
for(const [name,container,folder]of targets){
  const response=spawnSync('ssh',[...ssh,`docker exec -i ${container} node -`],{input:remote,encoding:'utf8',timeout:120000,maxBuffer:20_000_000});
  if(response.status!==0)throw new Error(response.stderr||'SSH manifest failed');
  const files=JSON.parse(response.stdout);fs.writeFileSync(path.join(dest,name+'-manifest.json'),JSON.stringify(files,null,2));
  const count={equal:0,host_only:0,different:0};
  for(const item of files){
    const local=path.join(root,folder,item.path);let state='host_only';
    if(fs.existsSync(local)){let data=fs.readFileSync(local);if(text.has(path.extname(local)))data=Buffer.from(data.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'));state=crypto.createHash('sha256').update(data).digest('hex')===item.sha256?'equal':'different';}
    count[state]++;if(state!=='equal')differences.push({target:name,local_path:folder+'/'+item.path,container_path:item.path,state,bytes:item.size});
  }
  console.log(JSON.stringify({target:name,files:files.length,...count}));
}
const sourceScript=String.raw`
import os,json,hashlib
from pathlib import Path
root=Path('/opt/geme-staging')
folders=['outputs/aegis','outputs/geme-media-worker','deploy/staging','deploy/production']
text={'.ts','.tsx','.js','.mjs','.cjs','.css','.json','.yaml','.yml','.svg','.md','.sql','.prisma','.cs','.csproj','.sln','.html','.xml','.txt','.config','.props','.targets'}
skip={'node_modules','.next','dist','generated','.git','.tmp','bin','obj','backups','releases','Properties'}
result=[]
for folder in folders:
 for directory,dirs,files in os.walk(root/folder):
  dirs[:]=[d for d in dirs if d not in skip]
  for name in files:
   p=Path(directory)/name
   if p.is_symlink() or name.startswith('.env') or any(x in name.lower() for x in ['secret','credential','appsettings']) or p.suffix in {'.pem','.key','.log','.pfx','.dll','.exe'}:continue
   if p.suffix not in text and name not in {'Caddyfile','Dockerfile','.dockerignore'}:continue
   b=p.read_bytes()
   if p.suffix in text:b=b.decode('utf-8-sig').replace('\r\n','\n').encode()
   result.append({'path':p.relative_to(root).as_posix(),'size':p.stat().st_size,'sha256':hashlib.sha256(b).hexdigest()})
print(json.dumps(result))
`;
const supplemental=spawnSync('ssh',[...ssh,'python3 -'],{input:sourceScript,encoding:'utf8',timeout:120000,maxBuffer:20_000_000});
if(supplemental.status!==0)throw Error(supplemental.stderr||'Host source audit failed');
const supplementalFiles=JSON.parse(supplemental.stdout);fs.writeFileSync(path.join(dest,'host-additional-source-manifest.json'),JSON.stringify(supplementalFiles,null,2));
const supplementalCount={equal:0,host_only:0,different:0};
for(const item of supplementalFiles){const local=path.join(root,item.path);let state='host_only';if(fs.existsSync(local)){let bytes=fs.readFileSync(local);if(text.has(path.extname(local)))bytes=Buffer.from(bytes.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'));state=crypto.createHash('sha256').update(bytes).digest('hex')===item.sha256?'equal':'different';}supplementalCount[state]++;if(state!=='equal')differences.push({target:'host-source',local_path:item.path,container_path:item.path,state,bytes:item.size});}
console.log(JSON.stringify({target:'host-source',files:supplementalFiles.length,...supplementalCount}));
fs.writeFileSync(path.join(dest,'differences.json'),JSON.stringify(differences,null,2));
const keys=['target','local_path','container_path','state','bytes'];const quote=value=>'"'+String(value??'').replaceAll('"','""')+'"';
fs.writeFileSync(path.join(dest,'differences.csv'),'\uFEFF'+[keys.map(quote).join(','),...differences.map(row=>keys.map(key=>quote(row[key])).join(','))].join('\r\n'));
console.log('Report saved:',dest);
