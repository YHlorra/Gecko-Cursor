import { test } from 'node:test';
import assert from 'node:assert/strict';
import {clientVersion, createXhsHost, describeFailure} from './xhs';
import {parseShareStateFromSearch} from '../gecko/morphs';

const user = parseShareStateFromSearch('?m=black_night&seed=7345');
const image = 'data:image/png;base64,AAAA';
const opts = (buildVersion: number | string) => ({miniToolEnv:{buildVersion}});

test('build suffix is ignored, missing version and malformed digits do not open versioned APIs', async () => {
  assert.equal(clientVersion(opts(9462004)),9462);
  assert.equal(clientVersion(opts('9530000')),9530);
  for (const invalid of [0,'9.53','09530000','bad', '0000000', '946000000000000001']) {
    assert.equal(clientVersion(opts(invalid)),0);
  }
  const unknown = await createXhsHost({miniTool:{share: async () => ({}),saveImageToPhotosAlbum: async () => ({})}});
  assert.deepEqual(unknown.actions,[]);
  assert.equal(unknown.persist,undefined);
});

test('modern media handling checks each result and reports a failed save', async () => {
  let input;
  const host = await createXhsHost({launchOptions:opts(9560000),miniTool:{
    saveMediaToPhotosAlbum: async args => {input=args;return {results:[{errCode:15101}]};},
  }});
  await assert.rejects(host.actions[0].run(image,'card',user),/未保存/);
  assert.deepEqual(input,{items:[{type:'image',filePath:image}]});
  assert.match(describeFailure({errCode:20001}), /权限/);
});

test('legacy save uses filePath while unavailable sharing stays absent', async () => {
  const host = await createXhsHost({launchOptions:opts('9420001'),miniTool:{
    saveImageToPhotosAlbum: async args => assert.deepEqual(args,{filePath:image}),
    share: async () => assert.fail('old client cannot share'),
  }});
  assert.deepEqual(host.actions.map(a=>a.id),['save']);
  assert.equal(await host.actions[0].run(image,'card',user),'已保存到相册');
});

test('sharing requires a user action and a resolved promise is not interpreted as delivery', async () => {
  const calls: string[] = [];
  const host = await createXhsHost({launchOptions:opts(9530000),miniTool:{
    postNote:async args=>{calls.push('post');assert.deepEqual(args?.mediaInfo,{image_resources:[{url:image}]});},
    share:async args=>{calls.push('share');assert.deepEqual(args,{type:'image',image_resource:image});},
  }});
  assert.deepEqual(calls,[]);
  assert.equal(await host.actions[1].run(image,'sticker',user),'');
  assert.match(await host.actions[0].run(image,'card',user),/查看/);
  assert.deepEqual(calls,['share','post']);
  assert.match(describeFailure({errCode:15502}),/全屏/);
});

test('XHS storage and the top capsule use the platform contract, without browser storage', async () => {
  // No DOM or browser storage is provided to this test.
  let data: string | undefined;
  const host = await createXhsHost({launchOptions:opts(9610000),miniTool:{
    async getWindowInfo() {return {menuButtons:{capsule:{bottom:55,width:98,height:32}},safeArea:{top:30,bottom:799},windowHeight:815};},
    async setStorage(args) {data=String(args?.data);},
    async getStorage() {return {data};},
  }});
  assert.equal(await host.load!(),null);
  await host.persist!(user);
  assert.deepEqual(await host.load!(),user);
  assert.deepEqual(await host.insets!(),{top:55,bottom:16});
});
