import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(),'mita-switch-test-'));
process.env.MITA_COCKPIT_DATA_DIR = path.join(home,'data');
process.env.MITA_CODEX_HOME = process.env.MITA_CLAUDE_HOME = home;
const {createSwitcher,desktopAvailable} = await import('../src/codex-switch.mjs');
const {createAccountRecord,CLI_BACKUPS_DIR,nextAccount,readAccountSecret,writeAccountSecret} = await import('../src/account-repo.mjs');
const {readEncryptedVaultFile} = await import('../src/crypto-vault.mjs');
after(()=>fs.rmSync(home,{force:true,recursive:true}));
const auth = path.join(home,'auth.json');
function makeAuth(sub, exp = Math.floor(Date.now()/1000)+3600) {
  const token = 'test.' + Buffer.from(JSON.stringify({sub,exp})).toString('base64url') + '.fixture';
  return JSON.stringify({tokens:{access_token:token, id_token:token,account_id:sub}});
}
const add = (name, exp) => createAccountRecord({name,modelGroup:'codex'}, {codexAuthRaw:makeAuth(name,exp)});
const a = add('first');
const b = add('second');
const expired = add('expired', 1);
const read = () => fs.readFileSync(auth,'utf8');
const original = makeAuth('first');
fs.writeFileSync(auth,original);

function setup({hold=false, tray=false, initial='window', fail=false, renew=false, pause=async()=>{}} = {}) {
  const actions = [];
  let state = initial;
  const worker = createSwitcher({
    pause,
    refresh:async id=>{
      if (renew) writeAccountSecret(id,{codexAuthRaw:makeAuth('expired')});
      return {ok:renew};
    },
    desktop:async command=>{
      if (command !== 'status') actions.push(command);
      if (command === 'close') state = tray || hold ? 'running' : 'stopped';
      if (command === 'quit' && !hold) state = 'stopped';
      if (command === 'start' && !fail) state = 'window';
      return state;
    }
  });
  return {worker,actions};
}
async function finish(job) {
  for(let i=0; i<50 && job.state==='running'; i++) await new Promise(resolve=>setImmediate(resolve));
  assert.notEqual(job.state,'running');
  return job;
}

test('isolated homes cannot operate the Windows desktop, cancellation and concurrent requests leave auth intact', async()=>{
  assert.equal(desktopAvailable,false);
  const {worker,actions} = setup();
  const job = worker.start(b.id);
  assert.throws(()=>worker.start(a.id));
  worker.status(job.key,true);
  assert.equal((await finish(job)).state,'cancelled');
  assert.deepEqual(actions,[]);
  assert.equal(read(),original);
});
test('expired authorization and a client that refuses to exit both block writes', async()=>{
  const failed = setup();
  assert.equal((await finish(failed.worker.start(expired.id))).state,'failed');
  assert.deepEqual(failed.actions,[]);
  const tray = setup({hold:true});
  assert.equal((await finish(tray.worker.start(b.id))).state,'failed');
  assert.deepEqual(tray.actions,['close','quit']);
  assert.equal(read(),original);
});
test('a rejected Windows shutdown request leaves the original login untouched', async()=>{
  fs.writeFileSync(auth, original);
  const worker = createSwitcher({
    desktop:async action=>{
      if (action === 'status') return 'running';
      if (action === 'quit') throw new Error('exit declined');
      throw new Error('unexpected action: ' + action);
    }
  });
  const job = await finish(worker.start(b.id));
  assert.equal(job.state,'failed');
  assert.equal(job.notes[3],'exit declined');
  assert.equal(job.written,false);
  assert.equal(read(),original);
});

test('cancelling during window close prevents the tray action and account write', async()=>{
  const {worker,actions} = setup({tray:true,pause:async()=>worker.status(job.key,true)});
  const job = worker.start(b.id);
  assert.equal((await finish(job)).state,'cancelled');
  assert.deepEqual(actions,['close']);
  assert.equal(read(),original);
});
test('restart follows verified switch, encrypted backup contains original, and workflow never exposes tokens', async()=>{
  const {worker,actions} = setup();
  const job = await finish(worker.start(b.id));
  assert.equal(job.state,'done');
  assert.deepEqual(actions,['close','start']);
  assert.equal(read(),readAccountSecret(b.id).codexAuthRaw);
  assert(!JSON.stringify(job).includes('.fixture'));
  const backup = path.join(CLI_BACKUPS_DIR,fs.readdirSync(CLI_BACKUPS_DIR)[0]);
  assert(!fs.readFileSync(backup,'utf8').includes('.fixture'));
  assert.equal(readEncryptedVaultFile(backup).codexAuthRaw,original);
  assert.notEqual(nextAccount('codex').id,b.id);
});
test('minimized and already hidden clients exit automatically before restart', async()=>{
  for (const initial of ['window','running','stopped']) {
    const {worker,actions} = setup({tray:true,initial});
    const job = await finish(worker.start(initial === 'running' ? b.id : a.id));
    assert.equal(job.state,'done');
    assert.deepEqual(actions,initial === 'window' ? ['close','quit','start'] :
      initial === 'running' ? ['quit','start'] : ['start']);
  }
});
test('renewal is rechecked and startup timeout reports the already changed disk identity', async()=>{
  const {worker} = setup({renew:true,fail:true});
  const job = await finish(worker.start(expired.id));
  assert.equal(job.state,'failed');
  assert.equal(job.written,true);
  assert.match(job.notes[job.index],/本机登录文件已切换/);
  assert.equal(read(),readAccountSecret(expired.id).codexAuthRaw);
});
