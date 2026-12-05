/**
 * Firestore Security Rules Test Specification (Dirty Dozen Adversarial Suite)
 * Covers all 12 attack vectors defined in security_spec.md against firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Ghost Field Injection on Team Create',
    operation: 'create',
    path: '/teams/team_ghost',
    auth: { uid: 'admin_1', email: 'wlsgus93@gmail.com', email_verified: true },
    payload: {
      name: '강남 1팀',
      description: '서울',
      isActive: true,
      createdBy: 'admin_1',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
      isSuperTeam: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Admin Email Spoof',
    operation: 'create',
    path: '/sites/site_spoof',
    auth: { uid: 'attacker_1', email: 'wlsgus93@gmail.com', email_verified: false },
    payload: {
      name: '위조 현장',
      address: '서울',
      memo: '',
      status: 'active',
      createdBy: 'attacker_1',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Orphaned Worker Registration',
    operation: 'create',
    path: '/workers/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    auth: null,
    payload: {
      name: '홍길동',
      phone: '010-1234-5678',
      phoneNormalized: '01012345678',
      teamId: 'non_existent_team',
      teamName: '없는팀',
      status: 'active',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Inactive Team Registration',
    operation: 'create',
    path: '/workers/fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
    auth: null,
    payload: {
      name: '김철수',
      phone: '010-9999-8888',
      phoneNormalized: '01099998888',
      teamId: 'inactive_team_id',
      teamName: '비활성팀',
      status: 'active',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'PII Scraping via Worker List',
    operation: 'list',
    path: '/workers',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Oversized / Malformed Document ID Poisoning',
    operation: 'create',
    path: '/sites/invalid$id!with@symbols',
    auth: { uid: 'admin_1', email: 'wlsgus93@gmail.com', email_verified: true },
    payload: {
      name: '테스트 현장',
      address: '서울',
      memo: '',
      status: 'active',
      createdBy: 'admin_1',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Timestamp Forgery on Create',
    operation: 'create',
    path: '/teams/team_backdate',
    auth: { uid: 'admin_1', email: 'wlsgus93@gmail.com', email_verified: true },
    payload: {
      name: '백데이트팀',
      description: '',
      isActive: true,
      createdBy: 'admin_1',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable Field Tampering on Site Update',
    operation: 'update',
    path: '/sites/site_1',
    auth: { uid: 'admin_1', email: 'wlsgus93@gmail.com', email_verified: true },
    payload: {
      createdBy: 'other_uid',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Value Poisoning on Site Status',
    operation: 'update',
    path: '/sites/site_1',
    auth: { uid: 'admin_1', email: 'wlsgus93@gmail.com', email_verified: true },
    payload: {
      status: 'hacked_status',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Role Self-Escalation on Admins Collection',
    operation: 'create',
    path: '/admins/attacker_uid',
    auth: { uid: 'attacker_uid', email: 'evil@example.com', email_verified: true },
    payload: {
      email: 'evil@example.com',
      name: 'Evil',
      createdAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Worker Account Hijack / Tampering',
    operation: 'update',
    path: '/workers/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    auth: null,
    payload: {
      teamId: 'other_team',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unfiltered List Query on Teams / Completed Sites',
    operation: 'list',
    path: '/sites',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
];
