import { ClubTypeChoice } from '@/components/ClubTypeChoice';
import { TopBar, Txt } from '@/components/ui';
import { clubLine } from '@/lib/club';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';

// Profile, "Change club": first the kind of club, then the club. The move is immediate.
export default function ChangeClub() {
  const { club } = useSession();
  return (
    <ClubTypeChoice
      header={
        <>
          <TopBar title={club?.current ? 'Change club' : 'Join a club'} />
          <Txt v="bodyLg" style={{ marginBottom: space(6) }}>
            {club?.current ? `You’re in ${clubLine(club)}. ` : ''}Which kind of club do you want to join? Your marks, gems and history stay with you.
          </Txt>
        </>
      }
    />
  );
}
