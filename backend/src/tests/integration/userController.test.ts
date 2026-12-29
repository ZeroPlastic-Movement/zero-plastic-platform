jest.mock('../../services/userService');
// requireSuperAdmin checks the account itself, so give the fake portal accounts their access.
jest.mock('../../config/prisma', () => ({
  prisma: {
    portalUser: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({ isSuperAdmin: where.id === 'admin-1', status: 'ACTIVE' })),
    },
  },
}));

import request from 'supertest';
import app from '../../app';
import * as userService from '../../services/userService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';

const mockUserService = userService as jest.Mocked<typeof userService>;

const volunteerToken = signAccessToken({ sub: 'user-1', roles: [] });
// Volunteer admin routes now need a web portal super admin token (separate login).
const adminToken = signPortalAccessToken({ sub: 'admin-1', superAdmin: true });
const portalLeaderToken = signPortalAccessToken({ sub: 'leader-1', superAdmin: false });

const sampleProfile = {
  id: 'user-1',
  email: 'volunteer@example.com',
  needsEmail: false,
  phone: null,
  status: 'ACTIVE' as const,
  detailsCompleted: true,
  verified: false,
  volunteerNumber: null,
  profile: {
    name: 'Nish',
    certificateName: null,
    birthday: null,
    bio: null,
    imageUrl: null,
    tier: 'ROOKIE' as const,
    volunteerType: null,
    companyName: null,
    interestClub: null,
    skills: [],
    interests: [],
    achievements: [],
  },
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('GET /users/me', () => {
  it('returns 401 without an access token', async () => {
    const res = await request(app).get('/users/me');
    expect(res.status).toBe(401);
  });

  it('returns 200 with the caller\'s own profile when authenticated', async () => {
    mockUserService.getProfile.mockResolvedValue(sampleProfile);

    const res = await request(app).get('/users/me').set('Authorization', `Bearer ${volunteerToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(sampleProfile);
    expect(mockUserService.getProfile).toHaveBeenCalledWith('user-1');
  });
});

describe('PATCH /users/me', () => {
  it('returns 400 for an empty body', async () => {
    const res = await request(app)
      .patch('/users/me')
      .set('Authorization', `Bearer ${volunteerToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(mockUserService.updateProfile).not.toHaveBeenCalled();
  });

  it('returns 200 and forwards the sanitized body on success', async () => {
    mockUserService.updateProfile.mockResolvedValue(sampleProfile);

    const res = await request(app)
      .patch('/users/me')
      .set('Authorization', `Bearer ${volunteerToken}`)
      .send({ name: 'Nish', unknownField: 'dropped' });

    expect(res.status).toBe(200);
    expect(mockUserService.updateProfile).toHaveBeenCalledWith('user-1', { name: 'Nish' });
  });
});

describe('POST /users/me/details', () => {
  it('returns 400 when required details are missing', async () => {
    const res = await request(app)
      .post('/users/me/details')
      .set('Authorization', `Bearer ${volunteerToken}`)
      .send({ name: 'Nish' });

    expect(res.status).toBe(400);
    expect(mockUserService.completeDetails).not.toHaveBeenCalled();
  });

  it('returns 200 with the profile on success', async () => {
    mockUserService.completeDetails.mockResolvedValue(sampleProfile);

    const res = await request(app)
      .post('/users/me/details')
      .set('Authorization', `Bearer ${volunteerToken}`)
      .send({ name: 'Nish Perera', phone: '+94771234567', birthday: '1995-05-01' });

    expect(res.status).toBe(200);
    expect(mockUserService.completeDetails).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ name: 'Nish Perera', phone: '+94771234567', birthday: expect.any(Date) }),
    );
  });
});

describe('admin-only routes', () => {
  it('rejects GET /users for a volunteer app token (separate login)', async () => {
    const res = await request(app).get('/users').set('Authorization', `Bearer ${volunteerToken}`);
    expect(res.status).toBe(401);
    expect(mockUserService.listUsers).not.toHaveBeenCalled();
  });

  it('rejects GET /users for a portal user who is not super admin', async () => {
    const res = await request(app).get('/users').set('Authorization', `Bearer ${portalLeaderToken}`);
    expect(res.status).toBe(403);
  });

  it('rejects a portal token on volunteer routes', async () => {
    const res = await request(app).get('/users/me').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(401);
  });

  it('allows GET /users for a caller with SUPER_ADMIN', async () => {
    mockUserService.listUsers.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });

    const res = await request(app).get('/users').set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(mockUserService.listUsers).toHaveBeenCalledWith({ page: 1, pageSize: 20 }, {});
  });

  it('rejects POST /users/:userId/suspend for a non-admin', async () => {
    const res = await request(app)
      .post('/users/user-2/suspend')
      .set('Authorization', `Bearer ${portalLeaderToken}`);
    expect(res.status).toBe(403);
  });

  it('allows POST /users/:userId/suspend for an admin', async () => {
    mockUserService.suspendUser.mockResolvedValue(undefined);

    const res = await request(app)
      .post('/users/user-2/suspend')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(204);
    expect(mockUserService.suspendUser).toHaveBeenCalledWith('user-2');
  });

  it('allows POST /users/:userId/activate for an admin', async () => {
    mockUserService.activateUser.mockResolvedValue(undefined);

    const res = await request(app)
      .post('/users/user-2/activate')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(204);
    expect(mockUserService.activateUser).toHaveBeenCalledWith('user-2');
  });

  it('allows GET /users/:userId for an admin', async () => {
    mockUserService.getProfile.mockResolvedValue(sampleProfile);

    const res = await request(app).get('/users/user-2').set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(mockUserService.getProfile).toHaveBeenCalledWith('user-2');
  });

  it('allows GET /users/search for an admin', async () => {
    mockUserService.searchUsers.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });

    const res = await request(app)
      .get('/users/search')
      .query({ q: 'nish' })
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(mockUserService.searchUsers).toHaveBeenCalledWith('nish', { page: 1, pageSize: 20 });
  });

  it('rejects an invalid tier on PATCH /users/:userId/tier', async () => {
    const res = await request(app)
      .patch('/users/user-2/tier')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tier: 'NOT_A_TIER' });

    expect(res.status).toBe(400);
    expect(mockUserService.setTier).not.toHaveBeenCalled();
  });

  it('allows PATCH /users/:userId/tier for an admin', async () => {
    mockUserService.setTier.mockResolvedValue(undefined);

    const res = await request(app)
      .patch('/users/user-2/tier')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tier: 'CHAMPION' });

    expect(res.status).toBe(204);
    expect(mockUserService.setTier).toHaveBeenCalledWith('user-2', 'CHAMPION');
  });

  it('allows DELETE /users/:userId for an admin', async () => {
    mockUserService.deleteUser.mockResolvedValue(undefined);

    const res = await request(app).delete('/users/user-2').set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(204);
    expect(mockUserService.deleteUser).toHaveBeenCalledWith('user-2');
  });
});
