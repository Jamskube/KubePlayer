// tools/xtream-probe.mjs against the mock panel: the report is complete and never carries the account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockServer } from '../tools/mock-xtream.mjs';
import { probe, readAccount, redactor } from '../tools/xtream-probe.mjs';

test('account file: BOM, CRLF, spaces and comments accepted; missing values named', () => {
  assert.deepEqual(readAccount('﻿# note\r\nserveur = http://a.tv:8080\r\nutilisateur=u1\r\nmot_de_passe= p=1 \r\n'), { server: 'http://a.tv:8080', user: 'u1', pass: 'p=1' });
  assert.throws(() => readAccount('serveur=x\nutilisateur=\n'), /utilisateur, mot_de_passe/);
});

test('redactor replaces raw, URL-encoded and JSON-escaped forms; leaves values under 4 characters', () => {
  const r = redactor({ server: '10.0.0.7:8080', user: 'probe-user', pass: 'p@ss/wo"rd' });
  assert.equal(r('/live/probe-user/p%40ss%2Fwo%22rd/1.ts "p@ss/wo\\"rd" http://10.0.0.7:8080'), '/live/«utilisateur»/«mot-de-passe»/1.ts "«mot-de-passe»" http://«serveur»:8080');
  assert.equal(redactor({ server: 'a.tv', user: 'ab', pass: '123' })('ab 123'), 'ab 123');
});

test('probe reports the mock panel without leaking user, password or host', async () => {
  const server = createMockServer({ live: 40, vod: 60, series: 12, user: 'probe-user', pass: 'p@ss/word#1' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { json, summary } = await probe({ server: `http://127.0.0.1:${server.address().port}`, user: 'probe-user', pass: 'p@ss/word#1' });
    const r = JSON.parse(json);
    assert.equal(r.synchro.type, 'done', summary);
    assert.deepEqual(r.synchro.counts, { live: 40, vod: 60, series: 12 });
    assert.equal(r.listes.vod.nombre, 60);
    assert.equal(r.details.films.length, 3);
    assert.equal(r.details.series.length, 2);
    for (const out of [json, summary]) {
      for (const secret of ['probe-user', 'p@ss', encodeURIComponent('p@ss/word#1'), '127.0.0.1']) assert.ok(!out.includes(secret), `leaked ${secret}`);
    }
    assert.ok(json.includes('«serveur»'), 'host-relative icons are redacted, not dropped');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
