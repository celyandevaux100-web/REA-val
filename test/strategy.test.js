import test from 'node:test';
import assert from 'node:assert/strict';
import {newStrategy,validateStrategy,playbackTrack,frameAt} from '../public/strategy.js';

test('animation entre deux étapes et saut d’une étape vide', () => {
  const strategy = newStrategy();
  strategy.steps[0] = {seconds:4,objects:[{id:'a',kind:'agent',position:[100,300]}]};
  strategy.steps[2] = {seconds:3,objects:[{id:'a',kind:'agent',position:[500,500]}]};
  const track = playbackTrack(strategy.steps);
  assert.deepEqual(track,[{index:0,start:0,duration:4},{index:2,start:4,duration:3}]);
  assert.deepEqual(frameAt(strategy.steps,track,1).objects[0].position,[200,350]);
  assert.equal(frameAt(strategy.steps,track,4).index,2);
  assert.deepEqual(strategy.steps[0].objects[0].position,[100,300]);
});

test('les imports rejettent les formats inconnus et filtrent les données non autorisées', () => {
  assert.throws(() => validateStrategy({version:0}));
  const strategy = newStrategy();
  strategy.steps[0] = {seconds:999,objects:[
    {id:'agent-1',kind:'agent',name:'Astra',position:[18,19],icon:'https://test.invalid/a.png'},
    {id:'agent-1',kind:'agent',name:'Doublon'},
    {id:'image-1',kind:'image',src:'data:image/svg+xml;base64,QQ=='},
    {id:'note-1',kind:'note',name:'B puis <A>',position:[300,450]}
  ]};
  strategy.audio = {name:'Piste',src:'data:audio/webm;codecs=opus;base64,YQ=='};
  const imported = validateStrategy(strategy);
  assert.equal(imported.steps[0].seconds,600);
  assert.deepEqual(imported.steps[0].objects.map(object => object.name),['Astra','B puis <A>']);
  assert.equal(imported.steps[0].objects[0].icon,'');
  assert.equal(imported.audio.src,strategy.audio.src);
  assert.deepEqual(validateStrategy(imported),imported);
});

test('les formes des sorts survivent à la sauvegarde et tournent par le chemin le plus court', () => {
  const strategy = newStrategy();
  const wall = {id:'mur',kind:'ability',agent:'Viper',name:'Écran toxique',shape:'wall',
    size:272,color:'#71ce7c',angle:175,position:[500,500]};
  strategy.steps[0] = {seconds:2,objects:[wall]};
  strategy.steps[1] = {seconds:2,objects:[{...wall,angle:-175}]};
  const imported = validateStrategy(strategy);
  assert.equal(imported.steps[0].objects[0].shape,'wall');
  assert.equal(imported.steps[0].objects[0].agent,'Viper');
  assert.equal(imported.steps[0].objects[0].size,272);
  assert.equal(frameAt(imported.steps,playbackTrack(imported.steps),1).objects[0].angle,180);
});
