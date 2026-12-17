const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chunkText, CHUNK_SIZE, CHUNK_OVERLAP } = require('../src/chunker');

function findOverlapLength(prev, next, maxCheck = CHUNK_OVERLAP) {
  const limit = Math.min(prev.length, next.length, maxCheck);
  for (let len = limit; len > 0; len--) {
    if (prev.endsWith(next.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

test('1: empty and whitespace-only text returns []', () => {
  assert.deepEqual(chunkText(''), []);
  assert.deepEqual(chunkText('   \r\n\t\0  '), []);
});
test('2: 100 characters returns exactly 1 chunk', () => {
  const text = 'a'.repeat(100);
  const chunks = chunkText(text);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0], text);
});

test('3: 5000 chars of normal text splits into chunks <= CHUNK_SIZE', () => {
  const sentence = 'The quick brown fox jumps over the lazy dog while testing chunk boundaries. ';
  const text = sentence.repeat(Math.ceil(5000 / sentence.length)).slice(0, 5000);
  const chunks = chunkText(text);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= CHUNK_SIZE);
  }
});

test('4: three 500-char paragraphs cut at paragraph breaks', () => {
  const p1 = 'alpha '.repeat(82) + 'ENDONE..';
  const p2 = 'bravo '.repeat(82) + 'ENDTWO..';
  const p3 = 'delta '.repeat(82) + 'ENDTHR..';
  const text = `${p1}\n\n${p2}\n\n${p3}`;
  const chunks = chunkText(text);
  assert.equal(chunks.length, 3);
  assert.ok(chunks[0].endsWith('ENDONE..'));
  assert.ok(chunks[1].endsWith('ENDTWO..'));
  assert.ok(chunks[2].endsWith('ENDTHR..'));
  assert.ok(!chunks[0].includes('bravo'));
  assert.ok(!chunks[1].includes('delta'));
});

test('5: 5000 chars with no spaces terminates with chunks <= CHUNK_SIZE', () => {
  const text = 'x'.repeat(5000);
  const chunks = chunkText(text);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= CHUNK_SIZE);
  }
});

test('6: CRLF line breaks give the same result as LF', () => {
  const unix = `${'First paragraph sentence. '.repeat(20)}\n\n${'Second paragraph sentence. '.repeat(20)}\n\n${'Third paragraph sentence. '.repeat(20)}`;
  const windows = unix.replace(/\n/g, '\r\n');
  assert.deepEqual(chunkText(windows), chunkText(unix));
});

test('7: consecutive chunks overlap from end of N to start of N+1', () => {
  const sentence = 'Ohm law relates voltage current and resistance in linear electrical circuits. ';
  const text = sentence.repeat(Math.ceil(3000 / sentence.length)).slice(0, 3000);
  const chunks = chunkText(text);
  assert.ok(chunks.length > 2);
  for (let i = 0; i < chunks.length - 1; i++) {
    const overlapLen = findOverlapLength(chunks[i], chunks[i + 1]);
    assert.ok(overlapLen > 0, `Expected overlap between chunk ${i} and ${i + 1}`);
  }
});

test('8: no empty, whitespace-only, or null-containing chunks', () => {
  const samples = [
    '',
    '   ',
    'short text\0with null',
    `${'word '.repeat(400)}\n\n   \n\n${'more '.repeat(400)}`,
    'z'.repeat(2500),
  ];
  for (const sample of samples) {
    const chunks = chunkText(sample);
    for (const chunk of chunks) {
      assert.ok(chunk.length > 0);
      assert.ok(chunk.trim().length > 0);
      assert.ok(!chunk.includes('\0'));
    }
  }
});