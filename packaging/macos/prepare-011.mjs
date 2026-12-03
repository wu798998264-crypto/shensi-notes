import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
import {resolve,join,relative} from 'node:path';
import {createHash,createPublicKey,verify} from 'node:crypto';
const [sourceArg,workArg,arch]=process.argv.slice(2);
assert(sourceArg&&workArg&&['arm64','x64'].includes(arch));
const source=resolve(sourceArg),work=resolve(workArg),app=join(work,'app');
const json=async p=>JSON.parse(await readFile(p));
const pkg=await json(join(source,'package.json')),release=await json(join(source,'release-build.json'));
assert.equal(pkg.name,'shensi-notes');assert.equal(pkg.version,'0.1.1');assert.equal(release.buildId,'20261203114900731');
const hash=b=>createHash('sha256').update(b).digest('hex');
await mkdir(app);
const exclude=new Set(['resources/thirdparty','resources/yunx/runtime/runtime','resources/dreamina-canvas/dreamina-canvas.exe']);
for(const name of ['apps','packages','resources','package.json','release-build.json','bundled-extensions.json']){
 await cp(join(source,name),join(app,name),{recursive:true,errorOnExist:true,force:false,filter:p=>{const path=relative(source,p).replaceAll('\\','/');return !exclude.has(path)&&! /\.(exe|dll|pyd|bat|cmd)$/i.test(path);}});
}
const changes=[];
async function replace(file,old,next){const p=join(app,file),text=await readFile(p,'utf8');assert.equal(text.split(old).length-1,1,'Unexpected source boundary: '+file);const result=text.replace(old,next);await writeFile(p,result);changes.push({file,sha256:hash(Buffer.from(result))});}
await replace('apps/desktop/yunx-engine.mjs',"'runtime','bin','java.exe'","'runtime','bin',process.platform==='win32'?'java.exe':'java'");
await replace('packages/official/external-browsers.mjs',"const profileRoots={edge:join(homedir(),'AppData/Local/Microsoft/Edge/User Data'),chrome:join(homedir(),'AppData/Local/Google/Chrome/User Data')};",`const profileRoots={edge:join(homedir(),'Library/Application Support/Microsoft Edge'),chrome:join(homedir(),'Library/Application Support/Google/Chrome')};
const macBrowsers={edge:'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',chrome:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'};
async function browserExecutable(value){if(!value.endsWith('.app'))return value;const {stdout}=await new Promise((accept,reject)=>{const child=spawn('/usr/libexec/PlistBuddy',['-c','Print :CFBundleExecutable',join(value,'Contents/Info.plist')],{stdio:['ignore','pipe','ignore']});let stdout='';child.stdout.on('data',d=>stdout+=d);child.once('error',reject);child.once('exit',code=>code===0?accept({stdout}):reject(Error('无法读取浏览器应用信息')));});const name=stdout.trim();if(!name||/[\\\\/]/.test(name)||name==='.'||name==='..')throw failure('浏览器应用信息无效');return join(value,'Contents/MacOS',name);}`);
await replace('packages/official/external-browsers.mjs',"AUTH_BROWSERS[entry.browserId]?.candidates||[]","[macBrowsers[entry.browserId]].filter(Boolean)");
await replace('packages/official/external-browsers.mjs',"const name=String(input.name||'').trim(),executable=String(input.executable||'').trim(),profileRoot=String(input.profileRoot||'').trim();","const name=String(input.name||'').trim(),executable=await browserExecutable(String(input.executable||'').trim()),profileRoot=String(input.profileRoot||'').trim();");
await replace('packages/official/external-browsers.mjs',"extname(executable).toLowerCase()!=='.exe'||",'')
await replace('packages/official/chushou-executor.mjs',"[...prefix,'-I','-c','import sys;","[...prefix,'-I','-B','-c','import sys;");
const wrapper="import {join} from 'node:path';\nconst r=process.resourcesPath;\nprocess.env.SHENSI_LIBTV_CLI_PATH ||= join(r,'cli/libtv');\nprocess.env.SHENSI_DREAMINA_CANVAS_EXECUTABLE ||= join(r,'cli/dreamina-canvas');\nprocess.env.SHENSI_NOTES_UPDATE_FEED ||= 'https://raw.githubusercontent.com/wu798998264-crypto/shensi-notes/main/catalog/macos-update.json';\nawait import('./main.mjs');\n";
await writeFile(join(app,'apps/desktop/main-macos.mjs'),wrapper);
pkg.main='apps/desktop/main-macos.mjs';await writeFile(join(app,'package.json'),JSON.stringify(pkg,null,2));
const bundled=await json(join(app,'bundled-extensions.json'));assert.equal(bundled.extensions.length,11);
for(const e of bundled.extensions)for(const [path,digest] of Object.entries(e.files))assert.equal(hash(await readFile(join(app,path))),digest,path);
const catalogPath=resolve('packaging/macos/catalog-011.json'),catalog=await json(catalogPath),keys=(await json(join(app,'resources/plugins/native-extension-trust.json'))).keys;
const {format,publishedAt,items,signature}=catalog;assert(verify(null,Buffer.from(JSON.stringify({format,publishedAt,items})),createPublicKey(keys[signature.keyId]),Buffer.from(signature.value,'base64url')));
assert.equal(items.filter(i=>i.hostVersion===pkg.version&&i.platform==='darwin').length,11);
const nativeFiles=JSON.parse(await readFile(resolve('packaging/macos/extension-dependencies-011.json')));
for(const [p,h] of Object.entries(nativeFiles))assert.equal(hash(await readFile(join(app,p))),h,p);
await cp(catalogPath,join(app,'resources/plugins/public-extension-catalog.json'));
const config={appId:'com.shensi.notes',productName:'神思',electronVersion:'42.4.0',asar:false,npmRebuild:false,nodeGypRebuild:false,directories:{app,output:join(work,'dist-'+arch)},files:['**/*','!node_modules/undici/docs/**/*'],extraResources:[{from:join(work,'runtime'),to:'.'}],afterSign:resolve('packaging/macos/after-sign.cjs'),mac:{icon:resolve('build/mac/icon.icns'),category:'public.app-category.productivity',identity:'-',hardenedRuntime:false,gatekeeperAssess:false,extendInfo:{NSMicrophoneUsageDescription:'神思使用麦克风在本机转换语音。'},target:[{target:'dmg',arch:[arch]}]},dmg:{artifactName:'Shensi-${version}-${arch}.dmg'},publish:null};
await writeFile(join(work,'builder.json'),JSON.stringify(config,null,2));console.log(JSON.stringify({version:pkg.version,arch,bundled:bundled.extensions.length,changes}));
