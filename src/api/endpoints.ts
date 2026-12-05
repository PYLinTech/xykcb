import { apiRequest } from './client';
import type {
  AcademicWarningsResponse,
  AuthPublicKeyResponse,
  CaptchaChallenge,
  ClassroomMetaResponse,
  ExamsResponse,
  GradesResponse,
  IdleClassroomsResponse,
  LoginRequest,
  LoginResponse,
  ScheduleResponse,
  SchoolsResponse,
  SocialGradesResponse,
  TeachingProgressResponse,
  TermsResponse,
  TextbooksResponse,
  TrainingPlanResponse,
  UserProfile,
} from './types';

export function getSchools(): Promise<SchoolsResponse> {
  return apiRequest<SchoolsResponse>('/api/v1/schools', { auth: false });
}

export function getAuthPublicKey(forceRefresh = false): Promise<AuthPublicKeyResponse> {
  return apiRequest<AuthPublicKeyResponse>('/api/v1/auth/public-key', {
    auth: false,
    query: forceRefresh ? { refresh: 1 } : undefined,
  });
}

export function getCaptcha(school: string): Promise<CaptchaChallenge> {
  return apiRequest<CaptchaChallenge>('/api/v1/auth/captcha', {
    auth: false,
    query: { school },
  });
}

export function login(payload: LoginRequest): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/api/v1/auth/login', {
    method: 'POST',
    auth: false,
    body: payload,
  });
}

export function getMe(params?: { refresh?: boolean }): Promise<UserProfile> {
  return apiRequest<UserProfile>('/api/v1/me', {
    query: {
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getTerms(params?: { refresh?: boolean }): Promise<TermsResponse> {
  return apiRequest<TermsResponse>('/api/v1/terms', {
    query: {
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getSchedule(params?: {
  termId?: string;
  scope?: 'term' | 'all';
  refresh?: boolean;
  token?: string;
  credential?: string;
  onSessionRefreshed?: (sessionToken: string, expiresAt: number) => void;
}): Promise<ScheduleResponse> {
  return apiRequest<ScheduleResponse>('/api/v1/schedule', {
    query: {
      termId: params?.termId,
      scope: params?.scope,
      refresh: params?.refresh ? 1 : undefined,
    },
    timeoutMs: params?.scope === 'all' ? 110_000 : undefined,
    overrideToken: params?.token,
    overrideCredential: params?.credential,
    onSessionRefreshed: params?.onSessionRefreshed,
  });
}

export function getGrades(params?: {
  termId?: string;
  mode?: 'all' | 'best';
  refresh?: boolean;
}): Promise<GradesResponse> {
  return apiRequest<GradesResponse>('/api/v1/grades', {
    query: {
      termId: params?.termId,
      mode: params?.mode,
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getSocialGrades(params?: {
  q?: string;
  refresh?: boolean;
}): Promise<SocialGradesResponse> {
  return apiRequest<SocialGradesResponse>('/api/v1/social-grades', {
    query: {
      q: params?.q,
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getExams(params?: {
  termId?: string;
  q?: string;
  refresh?: boolean;
}): Promise<ExamsResponse> {
  return apiRequest<ExamsResponse>('/api/v1/exams', {
    query: {
      termId: params?.termId,
      q: params?.q,
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getTrainingPlan(params?: {
  source?: 'guidance' | 'execution';
  termId?: string;
  nature?: string;
  attr?: string;
  q?: string;
  refresh?: boolean;
}): Promise<TrainingPlanResponse> {
  return apiRequest<TrainingPlanResponse>('/api/v1/training-plan', {
    query: {
      source: params?.source,
      termId: params?.termId,
      nature: params?.nature,
      attr: params?.attr,
      q: params?.q,
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getTeachingProgress(params?: {
  termId?: string;
  refresh?: boolean;
}): Promise<TeachingProgressResponse> {
  return apiRequest<TeachingProgressResponse>('/api/v1/teaching-progress', {
    query: {
      termId: params?.termId,
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getAcademicWarnings(params?: {
  refresh?: boolean;
}): Promise<AcademicWarningsResponse> {
  return apiRequest<AcademicWarningsResponse>('/api/v1/academic-warnings', {
    query: {
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getTextbooks(params?: {
  termId?: string;
  q?: string;
  course?: string;
  refresh?: boolean;
}): Promise<TextbooksResponse> {
  return apiRequest<TextbooksResponse>('/api/v1/textbooks', {
    query: {
      termId: params?.termId,
      q: params?.q,
      course: params?.course,
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getClassroomMeta(params?: {
  campusId?: string;
  termId?: string;
  refresh?: boolean;
}): Promise<ClassroomMetaResponse> {
  return apiRequest<ClassroomMetaResponse>('/api/v1/classrooms/meta', {
    query: {
      campusId: params?.campusId,
      termId: params?.termId,
      refresh: params?.refresh ? 1 : undefined,
    },
  });
}

export function getIdleClassrooms(params: {
  date: string;
  startNode: number;
  endNode: number;
  termId?: string;
  campusId?: string;
  buildingId?: string;
  refresh?: boolean;
}): Promise<IdleClassroomsResponse> {
  return apiRequest<IdleClassroomsResponse>('/api/v1/classrooms/idle', {
    query: {
      date: params.date,
      startNode: params.startNode,
      endNode: params.endNode,
      termId: params.termId,
      campusId: params.campusId,
      buildingId: params.buildingId,
      refresh: params.refresh ? 1 : undefined,
    },
  });
}
