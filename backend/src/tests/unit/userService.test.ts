jest.mock('../../repositories/userRepository');
jest.mock('../../services/inviteService', () => ({ rewardInviter: jest.fn(async () => undefined), useInviteCode: jest.fn(async () => ({ invitedBy: null })) }));
jest.mock('../../services/gemActivityService', () => ({ checkProfileComplete: jest.fn(async () => undefined), giveWelcomeBonus: jest.fn(async () => undefined) }));
jest.mock('../../utils/password', () => ({
  hashPassword: jest.fn(async (plain: string) => `hashed:${plain}`),
  verifyPassword: jest.fn(async () => true),
}));

import * as userRepository from '../../repositories/userRepository';
import * as userService from '../../services/userService';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';

const mockRepo = userRepository as jest.Mocked<typeof userRepository>;

const baseUser = {
  id: 'user-1',
  email: 'volunteer@example.com',
  phone: null as string | null,
  passwordHash: 'hashed:OldPassword1!',
  status: 'ACTIVE' as const,
  failedLoginAttempts: 0,
  lockedUntil: null,
  passwordChangedAt: null,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
};

const userWithProfile = {
  ...baseUser,
  memberships: [],
  profile: {
    id: 'profile-1',
    userId: 'user-1',
    name: 'Nish',
    bio: 'Beach cleanup enthusiast',
    imageUrl: null,
    tier: 'ROOKIE' as const,
    createdAt: new Date(),
    updatedAt: new Date(),
    achievements: [
      {
        profileId: 'profile-1',
        achievementId: 'ach-1',
        earnedAt: new Date('2026-01-01'),
        achievement: {
          id: 'ach-1',
          key: 'first_cleanup',
          name: 'First Cleanup',
          description: 'Completed your first project',
          createdAt: new Date(),
        },
      },
    ],
  },
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('getProfile', () => {
  it('returns a profile DTO including achievements', async () => {
    mockRepo.findUserWithProfile.mockResolvedValue(userWithProfile as never);

    const result = await userService.getProfile('user-1');

    expect(result.profile?.achievements).toEqual([
      { key: 'first_cleanup', name: 'First Cleanup', description: 'Completed your first project', earnedAt: userWithProfile.profile.achievements[0].earnedAt },
    ]);
  });

  it('throws NotFoundError when the user does not exist', async () => {
    mockRepo.findUserWithProfile.mockResolvedValue(null);

    await expect(userService.getProfile('missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('updateProfile', () => {
  it('updates and returns the refreshed profile', async () => {
    mockRepo.findUserWithProfile.mockResolvedValue(userWithProfile as never);
    mockRepo.updateProfile.mockResolvedValue({} as never);

    const result = await userService.updateProfile('user-1', { bio: 'Hello' });

    expect(mockRepo.updateProfile).toHaveBeenCalledWith('user-1', { bio: 'Hello' });
    expect(result.id).toBe('user-1');
  });

  it('allows a name change while the name is not locked yet', async () => {
    mockRepo.findUserWithProfile.mockResolvedValue(userWithProfile as never);
    mockRepo.updateProfile.mockResolvedValue({} as never);

    await userService.updateProfile('user-1', { name: 'New Name' });

    expect(mockRepo.updateProfile).toHaveBeenCalledWith('user-1', { name: 'New Name' });
  });

  it('refuses to change a locked name', async () => {
    const locked = { ...userWithProfile, profile: { ...userWithProfile.profile, nameLockedAt: new Date() } };
    mockRepo.findUserWithProfile.mockResolvedValue(locked as never);

    await expect(userService.updateProfile('user-1', { name: 'Other' })).rejects.toBeInstanceOf(BadRequestError);
    expect(mockRepo.updateProfile).not.toHaveBeenCalled();
  });

  it('accepts the same locked name unchanged', async () => {
    const locked = { ...userWithProfile, profile: { ...userWithProfile.profile, nameLockedAt: new Date() } };
    mockRepo.findUserWithProfile.mockResolvedValue(locked as never);
    mockRepo.updateProfile.mockResolvedValue({} as never);

    await userService.updateProfile('user-1', { name: 'Nish', bio: 'x' });
    expect(mockRepo.updateProfile).toHaveBeenCalled();
  });

  it('updates the mobile number when it is free', async () => {
    mockRepo.findUserWithProfile.mockResolvedValue(userWithProfile as never);
    mockRepo.findUserByPhone.mockResolvedValue(null);
    mockRepo.updatePhone.mockResolvedValue({} as never);

    await userService.updateProfile('user-1', { phone: '+94771234567' });

    expect(mockRepo.updatePhone).toHaveBeenCalledWith('user-1', '+94771234567');
    expect(mockRepo.updateProfile).not.toHaveBeenCalled();
  });

  it('rejects a mobile number used by another account', async () => {
    mockRepo.findUserWithProfile.mockResolvedValue(userWithProfile as never);
    mockRepo.findUserByPhone.mockResolvedValue({ ...baseUser, id: 'user-2' } as never);

    await expect(userService.updateProfile('user-1', { phone: '+94771234567' })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('throws NotFoundError when the user does not exist', async () => {
    mockRepo.findUserWithProfile.mockResolvedValue(null);

    await expect(userService.updateProfile('missing', { name: 'X' })).rejects.toBeInstanceOf(NotFoundError);
    expect(mockRepo.updateProfile).not.toHaveBeenCalled();
  });
});

describe('completeDetails', () => {
  const details = { name: 'Nish Perera', phone: '+94771234567', birthday: new Date('1995-05-01') };

  it('saves the details once and returns the profile', async () => {
    mockRepo.findUserById.mockResolvedValue({ ...baseUser, detailsCompletedAt: null } as never);
    mockRepo.findUserByPhone.mockResolvedValue(null);
    mockRepo.completeDetails.mockResolvedValue([] as never);
    mockRepo.findUserWithProfile.mockResolvedValue(userWithProfile as never);

    const result = await userService.completeDetails('user-1', details);

    expect(mockRepo.completeDetails).toHaveBeenCalledWith('user-1', details);
    expect(result.id).toBe('user-1');
  });

  it('can be corrected until the Volunteer has joined a club', async () => {
    mockRepo.findUserById.mockResolvedValue({ ...baseUser, detailsCompletedAt: new Date() } as never);
    mockRepo.hasJoinedClub.mockResolvedValue(false);
    mockRepo.findUserByPhone.mockResolvedValue({ ...baseUser } as never);
    mockRepo.findUserWithProfile.mockResolvedValue(userWithProfile as never);
    await userService.completeDetails('user-1', details);
    expect(mockRepo.completeDetails).toHaveBeenCalledWith('user-1', details);
  });

  it('refuses a second time after joining a club', async () => {
    mockRepo.hasJoinedClub.mockResolvedValue(true);
    mockRepo.findUserById.mockResolvedValue({ ...baseUser, detailsCompletedAt: new Date() } as never);
    await expect(userService.completeDetails('user-1', details)).rejects.toBeInstanceOf(ConflictError);
  });

  it('refuses a mobile number used by someone else', async () => {
    mockRepo.findUserById.mockResolvedValue({ ...baseUser, detailsCompletedAt: null } as never);
    mockRepo.findUserByPhone.mockResolvedValue({ ...baseUser, id: 'user-2' } as never);
    await expect(userService.completeDetails('user-1', details)).rejects.toBeInstanceOf(ConflictError);
  });

  it('throws NotFoundError for an unknown user', async () => {
    mockRepo.findUserById.mockResolvedValue(null);
    await expect(userService.completeDetails('missing', details)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('listUsers', () => {
  it('maps repository rows into summary DTOs with pagination metadata', async () => {
    mockRepo.listUsers.mockResolvedValue({
      items: [{ ...baseUser, profile: { name: 'Nish', tier: 'ROOKIE' } }] as never,
      total: 1,
    });

    const result = await userService.listUsers({ page: 1, pageSize: 20 }, {});

    expect(result).toEqual({
      items: [
        {
          id: 'user-1',
          email: 'volunteer@example.com',
          phone: null,
          status: 'ACTIVE',
          name: 'Nish',
          tier: 'ROOKIE',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });
  });
});

describe('searchUsers', () => {
  it('maps repository rows into summary DTOs', async () => {
    mockRepo.searchUsers.mockResolvedValue({
      items: [{ ...baseUser, profile: null }] as never,
      total: 1,
    });

    const result = await userService.searchUsers('nish', { page: 1, pageSize: 20 });

    expect(result.items[0]).toEqual({
      id: 'user-1',
      email: 'volunteer@example.com',
      phone: null,
      status: 'ACTIVE',
      name: null,
      tier: null,
    });
  });
});

describe('suspendUser / activateUser', () => {
  it('suspends an existing user', async () => {
    mockRepo.findUserById.mockResolvedValue(baseUser as never);
    mockRepo.updateStatus.mockResolvedValue({} as never);

    await userService.suspendUser('user-1');

    expect(mockRepo.updateStatus).toHaveBeenCalledWith('user-1', 'SUSPENDED');
  });

  it('activates an existing user', async () => {
    mockRepo.findUserById.mockResolvedValue(baseUser as never);
    mockRepo.updateStatus.mockResolvedValue({} as never);

    await userService.activateUser('user-1');

    expect(mockRepo.updateStatus).toHaveBeenCalledWith('user-1', 'ACTIVE');
  });

  it('throws NotFoundError for a missing user on suspend', async () => {
    mockRepo.findUserById.mockResolvedValue(null);

    await expect(userService.suspendUser('missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('setTier', () => {
  it('updates the tier for an existing user', async () => {
    mockRepo.findUserById.mockResolvedValue(baseUser as never);
    mockRepo.updateTier.mockResolvedValue({} as never);

    await userService.setTier('user-1', 'CHAMPION');

    expect(mockRepo.updateTier).toHaveBeenCalledWith('user-1', 'CHAMPION');
  });

  it('throws NotFoundError for a missing user', async () => {
    mockRepo.findUserById.mockResolvedValue(null);

    await expect(userService.setTier('missing', 'CHAMPION')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('deleteUser', () => {
  it('soft-deletes an existing user', async () => {
    mockRepo.findUserById.mockResolvedValue(baseUser as never);
    mockRepo.softDeleteUser.mockResolvedValue({} as never);

    await userService.deleteUser('user-1');

    expect(mockRepo.softDeleteUser).toHaveBeenCalledWith('user-1');
  });

  it('throws NotFoundError for a missing user', async () => {
    mockRepo.findUserById.mockResolvedValue(null);

    await expect(userService.deleteUser('missing')).rejects.toBeInstanceOf(NotFoundError);
  });
});
