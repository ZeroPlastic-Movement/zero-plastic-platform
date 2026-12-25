import { router } from 'expo-router';

/** Opens the screen a notification points at ("project:<id>", "gems", "points"...). */
export function openLink(link: string | null | undefined) {
  if (!link) return;
  const [kind, id] = link.split(':');
  switch (kind) {
    case 'project':
      return router.push({ pathname: '/project/[id]', params: { id } });
    case 'feedback':
      return router.push({ pathname: '/project/[id]', params: { id, feedback: '1' } });
    case 'gem':
      return router.push({ pathname: '/claim/[id]', params: { id } });
    case 'gems':
      return router.push('/gems');
    case 'points':
    case 'certificate':
      return router.push('/points');
    case 'person':
      return router.push({ pathname: '/person/[id]', params: { id } });
    case 'feed':
      return router.push('/feed');
    case 'club':
      return router.push('/club');
    case 'awards':
      return router.push('/month');
    case 'verify-student':
      return router.push('/verify-student');
    case 'letter':
      return router.push('/letters');
    case 'rewards':
      return router.push('/rewards');
    case 'notifications':
      return router.push('/notifications');
    case 'profile':
    case 'invite':
      return router.push('/profile');
    case 'message':
      return router.push({ pathname: '/message/[id]', params: { id } });
    default:
      return undefined;
  }
}
