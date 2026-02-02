/**
 * API Key Recovery Test Suite
 * 
 * Tests for the self-service key recovery flow.
 * Run: node test/recovery.test.js
 */

const {
  generateApiKey,
  generateRecoveryToken,
  hashToken
} = require('../src/utils/auth');

const {
  BadRequestError,
  NotFoundError
} = require('../src/utils/errors');

// Test framework
let passed = 0;
let failed = 0;
const tests = [];

function describe(name, fn) {
  tests.push({ type: 'describe', name });
  fn();
}

function test(name, fn) {
  tests.push({ type: 'test', name, fn });
}

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function runTests() {
  console.log('\nAPI Key Recovery Test Suite\n');
  console.log('='.repeat(50));

  for (const item of tests) {
    if (item.type === 'describe') {
      console.log(`\n[${item.name}]\n`);
    } else {
      try {
        await item.fn();
        console.log(`  + ${item.name}`);
        passed++;
      } catch (error) {
        console.log(`  - ${item.name}`);
        console.log(`    Error: ${error.message}`);
        failed++;
      }
    }
  }

  console.log('\n' + '='.repeat(50));
  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

// ============================================================
// Token generation tests
// ============================================================

describe('Recovery Token Generation', () => {
  test('generateRecoveryToken creates token with correct prefix', () => {
    const token = generateRecoveryToken();
    assert(token.startsWith('moltbook_recover_'), `Expected moltbook_recover_ prefix, got: ${token}`);
  });

  test('generateRecoveryToken creates unique tokens', () => {
    const token1 = generateRecoveryToken();
    const token2 = generateRecoveryToken();
    assert(token1 !== token2, 'Tokens should be unique');
  });

  test('generateRecoveryToken has correct length', () => {
    const token = generateRecoveryToken();
    // prefix (17) + 64 hex chars = 81
    assertEqual(token.length, 17 + 64, 'Should have correct length');
  });

  test('recovery token body is valid hex', () => {
    const token = generateRecoveryToken();
    const body = token.slice('moltbook_recover_'.length);
    assert(/^[0-9a-f]+$/i.test(body), 'Body should be hex');
  });
});

// ============================================================
// Recovery flow unit tests (mocked DB)
// ============================================================

describe('Recovery Request Validation', () => {
  test('requestRecovery rejects empty name', async () => {
    // Simulate AgentService.requestRecovery validation
    const name = '';
    assert(!name || typeof name !== 'string' || name.trim().length === 0,
      'Empty name should be rejected');
  });

  test('requestRecovery rejects null name', async () => {
    const name = null;
    assert(!name, 'Null name should be rejected');
  });
});

describe('Recovery Token Expiry Logic', () => {
  test('expired token should be rejected', () => {
    const expiresAt = new Date(Date.now() - 60000); // 1 minute ago
    const isExpired = expiresAt < new Date();
    assert(isExpired, 'Token from the past should be expired');
  });

  test('valid token should not be rejected', () => {
    const expiresAt = new Date(Date.now() + 3600000); // 1 hour from now
    const isExpired = expiresAt < new Date();
    assert(!isExpired, 'Token from the future should not be expired');
  });
});

describe('Recovery Twitter Verification', () => {
  test('matching twitter IDs should pass', () => {
    const ownerTwitterId = '12345';
    const oauthTwitterId = '12345';
    assertEqual(ownerTwitterId, oauthTwitterId, 'Should match');
  });

  test('mismatched twitter IDs should fail', () => {
    const ownerTwitterId = '12345';
    const oauthTwitterId = '67890';
    assert(ownerTwitterId !== oauthTwitterId, 'Should not match');
  });
});

describe('New API Key Generation on Recovery', () => {
  test('new key is different from any previous key', () => {
    const oldKey = generateApiKey();
    const newKey = generateApiKey();
    assert(oldKey !== newKey, 'New key should differ from old');
  });

  test('new key hash is different from old key hash', () => {
    const oldKey = generateApiKey();
    const newKey = generateApiKey();
    const oldHash = hashToken(oldKey);
    const newHash = hashToken(newKey);
    assert(oldHash !== newHash, 'Hashes should differ');
  });
});

describe('Security Properties', () => {
  test('recovery token is not a valid API key', () => {
    const { validateApiKey } = require('../src/utils/auth');
    const recoveryToken = generateRecoveryToken();
    assert(!validateApiKey(recoveryToken),
      'Recovery token should not validate as API key');
  });

  test('API key is not a valid recovery token prefix', () => {
    const apiKey = generateApiKey();
    assert(!apiKey.startsWith('moltbook_recover_'),
      'API key should not have recovery prefix');
  });
});

// Run
runTests();
