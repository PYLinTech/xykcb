type APIErrorCode =
  | 'OK'
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'SESSION_EXPIRED'
  | 'CREDENTIAL_KEY_EXPIRED'
  | 'INVALID_CREDENTIALS'
  | 'INVALID_CAPTCHA'
  | 'CAPTCHA_REQUIRED'
  | 'ACCOUNT_LOCKED'
  | 'NOT_FOUND'
  | 'UNSUPPORTED_SCHOOL'
  | 'METHOD_NOT_ALLOWED'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'UNSUPPORTED_CAPABILITY'
  | 'BRIDGE_NOT_CONFIGURED'
  | 'BRIDGE_UPSTREAM_ERROR'
  | 'INVALID_CLOSE_TOKEN'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'REQUEST_ABORTED'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR'
  | 'CRYPTO_UNAVAILABLE'
  | (string & {});

export interface APIResponse<T = unknown> {
  code: APIErrorCode;
  message?: string;
  data?: T;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: APIErrorCode;
  readonly data?: unknown;

  constructor(status: number, code: APIErrorCode, message: string, data?: unknown) {
    super(message || code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export type SchoolCapability =
  | 'profile'
  | 'terms'
  | 'schedule'
  | 'grades'
  | 'social_grades'
  | 'exams'
  | 'training_plan'
  | 'teaching_progress'
  | 'academic_warnings'
  | 'textbooks'
  | 'classrooms'
  | (string & {});

export type WeekStartDay = 1 | 7;

export interface SchoolSummary {
  id: string;
  name: Record<string, string>;
  loginType: string;
  requiresCaptcha: boolean;
  capabilities: SchoolCapability[];
  weekStartDay?: WeekStartDay;
}

export interface SchoolsResponse {
  schools: SchoolSummary[];
}

export interface CaptchaChallenge {
  challengeToken: string;
  imageDataUrl: string;
  expiresAt: number;
}

export interface CaptchaInput {
  token: string;
  code: string;
}

export interface AuthPublicKeyResponse {
  keyId: string;
  algorithm: string;
  publicKey: string;
}

export interface LoginRequest {
  encryptedCredential: string;
  captcha?: CaptchaInput;
}

export interface UserProfile {
  school: string;
  studentId: string;
  name?: string;
  gender?: string;
  academy?: string;
  major?: string;
  className?: string;
  birthDate?: string;
}

export interface LoginResponse {
  sessionToken: string;
  expiresAt: number;
  school: string;
  account: string;
  user?: UserProfile;
}

export interface TermMeta {
  termId: string;
  name?: string;
}

export interface TermsResponse {
  currentTermId: string;
  terms: TermMeta[];
}

export interface TimeSlot {
  section: number;
  start: string;
  end: string;
  periodGroup: number;
}

export interface TermConfig {
  termId: string;
  name?: string;
  startDate?: string;
  weekStartDay?: WeekStartDay;
  currentWeek?: number;
  totalWeeks: number;
  timeSlots: TimeSlot[];
  mergeableSections: string[];
}

export interface CourseItem {
  id: string;
  termId: string;
  courseCode?: string;
  planId?: string;
  name: string;
  teacher: string;
  location: string;
  weekday: number;
  sections: number[];
  weeks: number[];
  startTime?: string;
  endTime?: string;
}

export interface UnscheduledCourse {
  termId: string;
  courseCode?: string;
  name: string;
  teacher?: string;
  weeksText?: string;
  noticeType?: string;
}

export interface ScheduleResponse {
  currentTermId: string;
  activeTermId: string;
  terms: TermConfig[];
  availableTerms: TermMeta[];
  courses: CourseItem[];
  unscheduledCourses?: UnscheduledCourse[];
}

export interface GradeItem {
  courseCode: string;
  courseName: string;
  termId?: string;
  credit: string;
  score: string;
  gpa: string;
  gradeLevel?: string;
  scoreFlag?: string;
  examMethod?: string;
  examNature?: string;
  courseAttr?: string;
  courseNature?: string;
  passStatus?: string;
}

export interface GradesResponse {
  termId: string;
  mode: 'all' | 'best' | (string & {});
  studentId: string;
  name: string;
  avgGpa: string;
  avgScore?: string;
  totalCredits?: string;
  totalGradePoints?: string;
  terms: TermMeta[];
  items: GradeItem[];
}

export interface SocialGradeItem {
  id?: string;
  courseName: string;
  gradeName?: string;
  examDate?: string;
  overallScore: string;
  writtenScore?: string;
  practiceScore?: string;
  admissionTicket?: string;
}

export interface SocialGradesResponse {
  items: SocialGradeItem[];
}

export interface ExamItem {
  courseCode: string;
  courseName: string;
  location: string;
  time: string;
}

export interface ExamsResponse {
  termId: string;
  items: ExamItem[];
}

export interface HourBreakdownItem {
  code?: string;
  name: string;
  hours: string;
}

export interface TrainingPlanItem {
  courseCode: string;
  courseName: string;
  credit?: string;
  totalHours?: string;
  openSemester?: string;
  courseAttr?: string;
  courseNature?: string;
  courseSystem?: string;
  evalMethod?: string;
  department?: string;
  whetherToTest?: string;
  hourBreakdown?: HourBreakdownItem[];
}

export interface TrainingPlanResponse {
  source: 'guidance' | 'execution' | (string & {});
  termId?: string;
  items: TrainingPlanItem[];
}

export interface TeachingProgressItem {
  week: string;
  progressName: string;
  isCurrent: boolean;
}

export interface TeachingProgressResponse {
  termId: string;
  items: TeachingProgressItem[];
}

export interface AcademicWarningItem {
  id?: string;
  termId: string;
  majorName?: string;
  warningName: string;
  resultName?: string;
}

export interface AcademicWarningsResponse {
  currentTermId?: string;
  items: AcademicWarningItem[];
}

export interface TextbookItem {
  courseName?: string;
  courseNature?: string;
  textbookName: string;
  author?: string;
  isbn?: string;
  publisher?: string;
  edition?: string;
  unitPrice?: string;
}

export interface TextbooksResponse {
  termId: string;
  items: TextbookItem[];
}

interface NamedOption {
  id: string;
  name: string;
}

export interface ClassroomMetaResponse {
  termId?: string;
  campusId?: string;
  startDate?: string;
  endDate?: string;
  weekStartDay?: WeekStartDay;
  campuses: NamedOption[];
  buildings: NamedOption[];
  timeSlots: TimeSlot[];
}

export interface IdleClassroomItem {
  name: string;
  seatCount?: string;
  floor?: string;
  occupiedSections?: string;
}

export interface IdleClassroomsResponse {
  date: string;
  startNode: string;
  endNode: string;
  campusId?: string;
  buildingId?: string;
  items: IdleClassroomItem[];
}
