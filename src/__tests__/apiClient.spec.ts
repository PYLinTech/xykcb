import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, configureApiAuthHooks } from '@/api/client';
import * as endpoints from '@/api/endpoints';
import { ApiError } from '@/api/types';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('api client & endpoints', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('executes Single-Flight re-auth once across concurrent 401 SESSION_EXPIRED calls', async () => {
    let token = 'tok_expired';
    let refreshCalls = 0;

    configureApiAuthHooks({
      getToken: () => token,
      refreshSession: async () => {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 15));
        token = 'tok_fresh';
        return token;
      },
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      const url = String(input);
      if (authHeader !== 'Bearer tok_fresh') {
        return jsonResponse(401, {
          code: 'SESSION_EXPIRED',
          message: 'Session expired',
        });
      }
      if (url.includes('/api/v1/me')) {
        return jsonResponse(200, {
          code: 'OK',
          data: { school: 'hnit', studentId: '2023001', name: '测试同学' },
        });
      }
      if (url.includes('/api/v1/terms')) {
        return jsonResponse(200, {
          code: 'OK',
          data: { currentTermId: '2025-2026-2', terms: [] },
        });
      }
      return jsonResponse(200, {
        code: 'OK',
        data: { termId: '2025-2026-2', mode: 'all', items: [] },
      });
    });

    const [me, terms, grades] = await Promise.all([
      endpoints.getMe(),
      endpoints.getTerms(),
      endpoints.getGrades({ termId: '2025-2026-2', mode: 'all' }),
    ]);

    expect(refreshCalls).toBe(1);
    expect(me.studentId).toBe('2023001');
    expect(terms.currentTermId).toBe('2025-2026-2');
    expect(grades.termId).toBe('2025-2026-2');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('preserves CaptchaChallenge data on 428 CAPTCHA_REQUIRED during login', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse(428, {
        code: 'CAPTCHA_REQUIRED',
        message: 'Captcha verification required',
        data: {
          challengeToken: 'chg_123',
          imageDataUrl: 'data:image/png;base64,AAAA',
          expiresAt: 1999999999,
        },
      })
    );

    try {
      await endpoints.login({
        encryptedCredential: 'xykcb-cred1.testkey.abc',
      });
      expect.unreachable('should have rejected');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as ApiError;
      expect(apiErr.status).toBe(428);
      expect(apiErr.code).toBe('CAPTCHA_REQUIRED');
      expect((apiErr.data as { challengeToken: string }).challengeToken).toBe('chg_123');
    }
  });

  it('wires all v1 endpoint query parameters accurately', async () => {
    configureApiAuthHooks({
      getToken: () => 'tok_ok',
      refreshSession: async () => 'tok_ok',
    });

    const seenUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      seenUrls.push(String(input));
      return jsonResponse(200, { code: 'OK', data: {} });
    });

    await endpoints.getSchools();
    await endpoints.getAuthPublicKey();
    await endpoints.getCaptcha('usc');
    await endpoints.getSchedule({ termId: '2025-2026-2', scope: 'all' });
    await endpoints.getGrades({ termId: '2025-2026-2', mode: 'best' });
    await endpoints.getSocialGrades({ q: 'CET' });
    await endpoints.getExams({ termId: '2025-2026-2', q: '数学' });
    await endpoints.getTrainingPlan({
      source: 'execution',
      nature: '必修',
      attr: '专业核心',
      q: '算法',
    });
    await endpoints.getTeachingProgress({ termId: '2025-2026-2' });
    await endpoints.getAcademicWarnings();
    await endpoints.getTextbooks({ termId: '2025-2026-2', q: '算法', course: '数据结构' });
    await endpoints.getClassroomMeta({ campusId: 'c1', termId: '2025-2026-2' });
    await endpoints.getIdleClassrooms({
      date: '2026-04-15',
      startNode: 1,
      endNode: 4,
      campusId: 'c1',
      buildingId: 'b2',
    });

    expect(seenUrls.some((u) => u.endsWith('/api/v1/schools'))).toBe(true);
    expect(seenUrls.some((u) => u.endsWith('/api/v1/auth/public-key'))).toBe(true);
    expect(seenUrls.some((u) => u.endsWith('/api/v1/auth/captcha?school=usc'))).toBe(true);
    expect(
      seenUrls.some((u) => u.endsWith('/api/v1/schedule?termId=2025-2026-2&scope=all'))
    ).toBe(true);
    expect(
      seenUrls.some((u) => u.endsWith('/api/v1/grades?termId=2025-2026-2&mode=best'))
    ).toBe(true);
    expect(seenUrls.some((u) => u.endsWith('/api/v1/social-grades?q=CET'))).toBe(true);
    expect(
      seenUrls.some(
        (u) =>
          u.includes('/api/v1/training-plan?source=execution') &&
          u.includes('nature=') &&
          u.includes('attr=') &&
          u.includes('q=')
      )
    ).toBe(true);
    expect(
      seenUrls.some(
        (u) =>
          u.includes('/api/v1/textbooks?termId=2025-2026-2') &&
          u.includes('q=') &&
          u.includes('course=')
      )
    ).toBe(true);
    expect(
      seenUrls.some((u) =>
        u.endsWith(
          '/api/v1/classrooms/idle?date=2026-04-15&startNode=1&endNode=4&campusId=c1&buildingId=b2'
        )
      )
    ).toBe(true);
  });

  it('classifies external AbortSignal cancellation as REQUEST_ABORTED rather than UPSTREAM_TIMEOUT', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(
      apiRequest('/api/v1/health', { auth: false, signal: preAborted.signal })
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'REQUEST_ABORTED',
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    const midController = new AbortController();
    fetchSpy.mockImplementationOnce(async (_input, init) => {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    });

    const pending = apiRequest('/api/v1/health', { auth: false, signal: midController.signal });
    midController.abort();
    await expect(pending).rejects.toMatchObject({
      name: 'ApiError',
      code: 'REQUEST_ABORTED',
    });
  });

  it('enforces timeout while reading response.text() body', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_input, init) => {
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: () =>
          new Promise<string>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const abortErr = new Error('Timed out');
              abortErr.name = 'AbortError';
              reject(abortErr);
            });
          }),
      } as unknown as Response;
    });

    await expect(
      apiRequest('/api/v1/health', { auth: false, timeoutMs: 25 })
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'UPSTREAM_TIMEOUT',
    });
  });

  it('sends X-XYKCB-Credential header, syncs refreshed session headers, and forwards triggerError on 401', async () => {
    const refreshed = vi.fn();
    let triggerErr: ApiError | undefined;

    configureApiAuthHooks({
      getToken: () => 'tok_old',
      getCredential: () => 'xykcb-cred1.testkey.cipher',
      getAccountKey: () => 'hnit:1001',
      refreshSession: async (err) => {
        triggerErr = err;
        throw err ?? new ApiError(401, 'SESSION_EXPIRED', 'Expired');
      },
      onSessionRefreshed: refreshed,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'OK', data: { studentId: '1001' } }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-XYKCB-Session-Token': 'tok_new_from_header',
          'X-XYKCB-Session-Expires-At': '2000000123',
        },
      })
    );

    const data = await endpoints.getMe();
    expect(data.studentId).toBe('1001');
    const reqInit = fetchSpy.mock.calls[0][1] as RequestInit;
    expect((reqInit.headers as Record<string, string>)['X-XYKCB-Credential']).toBe(
      'xykcb-cred1.testkey.cipher'
    );
    expect(refreshed).toHaveBeenCalledWith('tok_new_from_header', 2000000123, 'hnit:1001');

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'CREDENTIAL_KEY_EXPIRED', message: 'Key rotated' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(endpoints.getMe()).rejects.toMatchObject({
      code: 'CREDENTIAL_KEY_EXPIRED',
    });
    expect(triggerErr?.code).toBe('CREDENTIAL_KEY_EXPIRED');

    // 428 CAPTCHA_REQUIRED on a protected endpoint forwards embedded CaptchaChallenge via triggerError
    fetchSpy
      .mockResolvedValueOnce(
        jsonResponse(428, {
          code: 'CAPTCHA_REQUIRED',
          message: 'Captcha verification is required',
          data: {
            challengeToken: 'chg_protected_1',
            imageDataUrl: 'data:image/png;base64,BBBB',
            expiresAt: 2000000456,
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, { code: 'OK', data: { school: 'usc', studentId: '1001' } })
      );

    let captchaChallengeSeen = '';
    configureApiAuthHooks({
      getToken: () => 'tok_old',
      getCredential: () => 'xykcb-cred1.testkey.cipher',
      getAccountKey: () => 'usc:1001',
      refreshSession: async (err) => {
        captchaChallengeSeen = (err?.data as { challengeToken?: string } | undefined)?.challengeToken || '';
        return 'tok_after_captcha';
      },
    });
    const uscMe = await endpoints.getMe();
    expect(uscMe.studentId).toBe('1001');
    expect(captchaChallengeSeen).toBe('chg_protected_1');
  });

  it('forwards refresh=1 across all feature endpoints when refresh option is true', async () => {
    const seenUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      seenUrls.push(String(input));
      return jsonResponse(200, { code: 'OK', data: {} });
    });

    configureApiAuthHooks({
      getToken: () => 'tok_1',
      refreshSession: async () => 'tok_1',
    });

    await endpoints.getMe({ refresh: true });
    await endpoints.getTerms({ refresh: true });
    await endpoints.getGrades({ termId: '2025-2026-2', mode: 'all', refresh: true });
    await endpoints.getSocialGrades({ refresh: true });
    await endpoints.getExams({ termId: '2025-2026-2', refresh: true });
    await endpoints.getTrainingPlan({ source: 'guidance', refresh: true });
    await endpoints.getTeachingProgress({ termId: '2025-2026-2', refresh: true });
    await endpoints.getAcademicWarnings({ refresh: true });
    await endpoints.getTextbooks({ termId: '2025-2026-2', refresh: true });
    await endpoints.getClassroomMeta({ campusId: 'c1', refresh: true });
    await endpoints.getIdleClassrooms({
      date: '2026-04-15',
      startNode: 1,
      endNode: 2,
      refresh: true,
    });
    await endpoints.getGrades({ termId: '2025-2026-2', mode: 'all' });

    expect(seenUrls.some((u) => u.includes('/api/v1/me?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/terms?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/grades?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/social-grades?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/exams?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/training-plan?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/teaching-progress?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/academic-warnings?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/textbooks?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/classrooms/meta?') && u.includes('refresh=1'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('/api/v1/classrooms/idle?') && u.includes('refresh=1'))).toBe(true);
    expect(
      seenUrls.some(
        (u) => u.includes('/api/v1/grades?termId=2025-2026-2&mode=all') && !u.includes('refresh=')
      )
    ).toBe(true);
  });
});
