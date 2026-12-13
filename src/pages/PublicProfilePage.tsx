import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Briefcase, GraduationCap, ExternalLink } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import ClnchMemberCard from '../components/ClnchMemberCard';
import OrgLogoBadge from '../components/OrgLogoBadge';
import {
  loadPublicProfileSnapshot,
  resolvePublicHandle,
  sanitizePublicHandle,
} from '../utils/publicProfile';

export default function PublicProfilePage() {
  const { handle = '' } = useParams<{ handle: string }>();
  const { user } = useAuth();
  const { profile } = useOnboarding();

  const normalizedRouteHandle = sanitizePublicHandle(handle);

  const activeUserHandle = useMemo(() => {
    const fullName =
      profile.fullName ||
      [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim();
    return resolvePublicHandle(profile.publicHandle, fullName, user?.email);
  }, [profile.publicHandle, profile.fullName, profile.firstName, profile.lastName, user?.email]);

  const snapshot = useMemo(() => loadPublicProfileSnapshot(normalizedRouteHandle), [normalizedRouteHandle]);

  const matchesActiveUser =
    Boolean(user) && (!normalizedRouteHandle || normalizedRouteHandle === activeUserHandle);

  const publicView = useMemo(() => {
    if (matchesActiveUser) {
      const fullName =
        profile.fullName ||
        [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() ||
        'CLNCH Member';
      const locationDisplay = [profile.city, profile.country].filter(Boolean).join(', ');
      return {
        handle: activeUserHandle,
        fullName,
        headline: profile.roleType || profile.experiences[0]?.title || '',
        organization:
          profile.experiences[0]?.organization || profile.educations[0]?.institution || '',
        avatarUrl: profile.avatarUrl || '',
        memberSince: profile.memberSince,
        location: profile.showLocationOnCard && locationDisplay ? locationDisplay : undefined,
        verifiedEmail: profile.showEmailOnCard && user?.email ? user.email : undefined,
        experiences: profile.experiences,
        educations: profile.educations,
        linkedinUrl: profile.linkedinUrl || '',
      };
    }

    if (snapshot) {
      return {
        ...snapshot,
        experiences: snapshot.experiences || [],
        educations: snapshot.educations || [],
        linkedinUrl: snapshot.linkedinUrl || '',
      };
    }

    return null;
  }, [matchesActiveUser, profile, activeUserHandle, user?.email, snapshot]);

  return (
    <div className="min-h-[100dvh] bg-[#f4f9fc] text-[#062438] px-4 sm:px-6 py-8 sm:py-12">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="flex items-center justify-between gap-4">
          <Link
            to={user ? '/profile' : '/login'}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#02668c] hover:text-[#014870] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{user ? 'Back to CLNCH' : 'Sign in to CLNCH'}</span>
          </Link>
          <span className="text-xs font-medium text-[#4d6b7d] truncate">
            clnch.tech/u/{normalizedRouteHandle || activeUserHandle}
          </span>
        </div>

        {publicView ? (
          <div className="space-y-8">
            <div className="flex flex-col items-center">
              <ClnchMemberCard
                fullName={publicView.fullName}
                headline={publicView.headline}
                organization={publicView.organization}
                location={publicView.location}
                showLocation={Boolean(publicView.location)}
                verifiedEmail={publicView.verifiedEmail}
                showEmail={Boolean(publicView.verifiedEmail)}
                publicHandle={publicView.handle}
                avatarUrl={publicView.avatarUrl}
                memberSince={publicView.memberSince}
              />
            </div>

            {(publicView.experiences.length > 0 || publicView.educations.length > 0 || publicView.linkedinUrl) && (
              <div className="bg-white border border-[#d8e7ef] rounded-2xl p-6 space-y-6 shadow-xs">
                {publicView.experiences.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#4a6475]">
                      <Briefcase className="w-3.5 h-3.5 text-[#027ea6]" />
                      <span>Experience</span>
                    </div>
                    <div className="divide-y divide-[#eef5f9]">
                      {publicView.experiences.map((exp) => (
                        <div key={exp.id} className="py-3 first:pt-0 last:pb-0 flex items-center gap-3.5">
                          <OrgLogoBadge name={exp.organization} kind="experience" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#062438] truncate">
                              {exp.title}
                            </p>
                            <p className="text-xs text-[#4a6475] truncate">{exp.organization}</p>
                            {(exp.startDate || exp.endDate) && (
                              <p className="text-[11px] text-[#6b8596] mt-0.5">
                                {[exp.startDate, exp.endDate].filter(Boolean).join(' to ')}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {publicView.educations.length > 0 && (
                  <div className="space-y-3 pt-2 border-t border-[#eef5f9]">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#4a6475]">
                      <GraduationCap className="w-3.5 h-3.5 text-[#027ea6]" />
                      <span>Education</span>
                    </div>
                    <div className="divide-y divide-[#eef5f9]">
                      {publicView.educations.map((edu) => (
                        <div key={edu.id} className="py-3 first:pt-0 last:pb-0 flex items-center gap-3.5">
                          <OrgLogoBadge name={edu.institution} kind="education" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#062438] truncate">
                              {edu.degree}
                            </p>
                            <p className="text-xs text-[#4a6475] truncate">{edu.institution}</p>
                            {(edu.startDate || edu.endDate) && (
                              <p className="text-[11px] text-[#6b8596] mt-0.5">
                                {[edu.startDate, edu.endDate].filter(Boolean).join(' to ')}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {publicView.linkedinUrl && (
                  <div className="pt-2 border-t border-[#eef5f9]">
                    <a
                      href={
                        publicView.linkedinUrl.startsWith('http')
                          ? publicView.linkedinUrl
                          : `https://${publicView.linkedinUrl}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#015b85] hover:underline"
                    >
                      <span>LinkedIn profile</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white border border-[#d8e7ef] rounded-2xl p-8 text-center space-y-3">
            <h1 className="font-editorial text-2xl text-[#062438]">
              CLNCH Public Profile
            </h1>
            <p className="text-sm text-[#4a6475] max-w-md mx-auto">
              This public CLNCH profile link (<span className="font-medium">clnch.tech/u/{normalizedRouteHandle || 'member'}</span>) has not been published on this device yet.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
