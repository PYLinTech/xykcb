import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as endpoints from '@/api/endpoints';
import {
  clearCachedPublicKey,
  encryptCredential,
  isEncryptedCredential,
} from '@/utils/credentialCrypto';

function spkiBytesToPem(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary).replace(/(.{64})/g, '$1\n');
  return `-----BEGIN PUBLIC KEY-----\n${b64}\n-----END PUBLIC KEY-----`;
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

describe('credentialCrypto RSA-OAEP-256', () => {
  beforeEach(() => {
    clearCachedPublicKey();
  });

  afterEach(() => {
    clearCachedPublicKey();
    vi.restoreAllMocks();
  });

  it('encrypts credentials with server SPKI public key, caches the key, and decrypts cleanly', async () => {
    const pair = await globalThis.crypto.subtle.generateKey(
      {
        name: 'RSA-OAEP',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['encrypt', 'decrypt']
    );
    const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', pair.publicKey));
    const pem = spkiBytesToPem(spki);

    const keySpy = vi.spyOn(endpoints, 'getAuthPublicKey').mockResolvedValue({
      keyId: 'deadbeef12345678',
      algorithm: 'RSA-OAEP-256',
      publicKey: pem,
    });

    const token1 = await encryptCredential({
      school: 'hnit',
      account: '20240001',
      password: 'MySecretPassword!123',
    });
    const token2 = await encryptCredential({
      school: 'hnit',
      account: '20240001',
      password: 'AnotherPassword',
    });

    expect(keySpy).toHaveBeenCalledTimes(1);
    expect(isEncryptedCredential(token1)).toBe(true);
    expect(token1).not.toContain('MySecretPassword!123');
    expect(token1).not.toBe(token2);

    const parts = token1.split('.');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('xykcb-cred1');
    expect(parts[1]).toBe('deadbeef12345678');

    const cipherBytes = fromBase64Url(parts[2]);
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      pair.privateKey,
      cipherBytes
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as {
      v: number;
      sch: string;
      acc: string;
      pwd: string;
    };
    expect(parsed).toEqual({
      v: 1,
      sch: 'hnit',
      acc: '20240001',
      pwd: 'MySecretPassword!123',
    });

    clearCachedPublicKey();
    await encryptCredential({
      school: 'hynu',
      account: '20240002',
      password: 'pwd2',
    });
    expect(keySpy).toHaveBeenCalledTimes(2);
  });
});
