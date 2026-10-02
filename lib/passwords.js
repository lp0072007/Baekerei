'use strict';

// Password hashing with scrypt (built into Node.js).
// Stored format: scrypt$<salt base64>$<hash base64>

const crypto = require('crypto');

const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };
const PREFIX = 'scrypt$';

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return `${PREFIX}${salt.toString('base64')}$${hash.toString('base64')}`;
}

function isHashed(stored) {
  return typeof stored === 'string' && stored.startsWith(PREFIX);
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function verifyPassword(password, stored) {
  if (isHashed(stored)) {
    const [, saltB64, hashB64] = stored.split('$');
    const expected = Buffer.from(hashB64 || '', 'base64');
    if (!saltB64 || expected.length !== KEY_LENGTH) return false;
    const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), KEY_LENGTH, SCRYPT_OPTIONS);
    return crypto.timingSafeEqual(actual, expected);
  }
  // Plain-text fallback (discouraged): compare hashes to keep it constant-time
  return crypto.timingSafeEqual(sha256(password), sha256(stored));
}

// A fixed hash used to keep timing the same when the user does not exist
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

module.exports = { hashPassword, verifyPassword, isHashed, DUMMY_HASH };
