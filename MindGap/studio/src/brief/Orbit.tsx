import { useId } from 'react';

export function Orbit({ size = 24 }: { size?: number }) {
  const id = useId().replaceAll(':', '');
  return (
    <svg aria-hidden="true" width={size} height={size} fill="none" viewBox="0 0 32 32">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2=".87" y2="1">
          <stop stopColor="#a795ff" />
          <stop offset=".68" stopColor="#6252df" />
          <stop offset="1" stopColor="#4032bc" />
        </linearGradient>
      </defs>
      <path
        fill={'url(#' + id + ')'}
        d="M16 1C25 1 31 7 31 15S25 29 16 29c-2 0-4-.2-5-1L4 31l.9-6.6C2.8 22 1 19 1 15 1 7 7 1 16 1Z"
      />
      <path
        d="M7.5 14c3.5-1 6 .2 8.5 3 2.5-2.8 5-4 8.5-3v7c-3.5-.7-6 .1-8.5 2.4C13.5 21 11 20.3 7.5 21Z"
        fill="white"
      />
      <circle cx="16" cy="10" r="3.2" fill="#89f2d3" />
    </svg>
  );
}
