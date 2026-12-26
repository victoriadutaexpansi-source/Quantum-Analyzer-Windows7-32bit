import { useState } from 'react';
import { Activity } from 'lucide-react';
import { getOrganAssetUrl } from '../lib/healthModel';

interface OrganThumbProps {
  organKey: string;
  alt: string;
  className?: string;
}

export function OrganThumb({ organKey, alt, className = 'w-10 h-10' }: OrganThumbProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${className} shrink-0 rounded-md bg-[#040c14] border border-[#1d3549] flex items-center justify-center text-cyan-500/60`}
        aria-label={alt}
      >
        <Activity className="w-4 h-4" />
      </div>
    );
  }

  return (
    <div
      className={`${className} shrink-0 rounded-md bg-black border border-[#1d3549] overflow-hidden flex items-center justify-center`}
    >
      <img
        src={getOrganAssetUrl(organKey)}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain"
        loading="eager"
      />
    </div>
  );
}
