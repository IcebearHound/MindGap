import { useId } from 'react';
// Geometry for the session cover. All strokes, paper layers and timing marks
// are vector, so the same cover also works on high density mobile displays.
export function ReadingArt() {
  const start = 'art' + useId().replaceAll(':', '');
  const g = (n: string) => 'url(#' + start + n + ')';
  return (
    <svg viewBox="0 0 424 306" className="reading-art" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={start + 'a'} x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#c0b7ff" />
          <stop offset="1" stopColor="#7762ef" />
        </linearGradient>
        <linearGradient id={start + 'b'} x1=".5" y1=".3" x2=".8" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#dcdafe" />
        </linearGradient>
        <linearGradient id={start + 'c'} x1=".1" y1=".25" x2=".9" y2=".55">
          <stop stopColor="#e9e6ff" />
          <stop offset=".95" stopColor="#fff" />
        </linearGradient>
        <linearGradient id={start + 'd'} x1=".5" y1="0" x2=".54" y2="1">
          <stop stopColor="#afeddc" />
          <stop offset="1" stopColor="#58cee1" />
        </linearGradient>
        <linearGradient id={start + 'e'} x1=".5" y1=".1" x2=".5" y2="1">
          <stop stopColor="#aa90ff" />
          <stop offset="1" stopColor="#674ce4" />
        </linearGradient>
        <filter id={start + 'f'} x="-50%" y="-50%" width="200%" height="220%">
          <feDropShadow dx="0" dy="9" stdDeviation="9" floodColor="#5750b6" floodOpacity=".19" />
        </filter>
        <filter id={start + 'shadow'}>
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>
      <ellipse cx="220" cy="244" rx="132" ry="12" filter={g('shadow')} fill="#6c5ae1" opacity=".27" />
      <path
        d="M59 111C68 59 172 21 255 31c79 10 125 63 101 139"
        stroke="#fff"
        strokeDasharray="3 7"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="76" cy="82" r="5.5" fill="#fff" />
      <circle cx="309" cy="51" r="6" fill="#fff" />
      <g filter={g('f')} transform="translate(59 82) rotate(-10 153 80)">
        <rect x="28" y="14" width="253" height="156" rx="18" fill="#674dda" />
        <rect x="32" y="6" width="243" height="157" rx="16" fill="white" />
        <rect x="28" y="0" width="253" height="158" rx="18" fill={g('a')} />
        <rect x="30" y="0" width="249" height="155" rx="17" stroke="#e8e3ff" strokeWidth="2" />
        <circle cx="55" cy="24" r="8" fill="#efeaff" />
      </g>
      <g transform="translate(115 49) rotate(9 101 78)" filter={g('f')}>
        <rect x="0" y="3" width="214" height="152" fill="#b2a7f2" rx="14" />
        <rect width="214" height="151" fill={g('b')} stroke="white" strokeWidth="2" rx="14" />
        <rect x="13" y="11" width="188" height="127" rx="7" fill="white" />
        <rect x="29" y="29" width="52" height="9" rx="4.5" fill="#7662e7" />
        <rect x="29" y="47" width="89" height="5" rx="2.5" fill="#cdc7fa" />
        <rect x="29" y="59" width="63" height="5" rx="2.5" fill="#dad6fa" />
        <rect x="29" y="74" width="95" height="44" rx="5" fill="#f0edff" />
        {[0.28, 0.52, 0.43, 0.74, 0.93].map((h, i) => (
          <rect
            key={i}
            x={40 + i * 16}
            y={112 - h * 35}
            width="10"
            height={h * 35}
            fill={i === 4 ? '#67c4c0' : '#9b8af5'}
            rx="2"
          />
        ))}
        <path d="M159 46A30 30 0 1 1 139 55" stroke="#e1deff" strokeWidth="13" />
        <path d="M159 46A30 30 0 0 1 186 89" stroke="#8271e7" strokeWidth="13" />
        <path d="M184 94A30 30 0 0 1 150 105" stroke="#81dac4" strokeWidth="13" />
      </g>
      <g transform="translate(87 139) rotate(-6 79 53)" filter={g('f')}>
        <path d="M0 4 Q38-5 80 11 Q118-5 160 4 L160 98 Q118 90 80 107 Q42 90 0 98Z" fill="#5c46c5" />
        <path d="M4 0 Q43-10 80 8 L80 99 Q36 82 4 91Z" fill={g('c')} />
        <path d="M80 8 Q115-10 156 0 L156 91 Q117 83 80 99Z" fill={g('b')} />
        <path d="M80 8v91" stroke="#cbbee9" strokeWidth="2" />
        <g strokeWidth="4" strokeLinecap="round" opacity=".68">
          <path
            d="M19 19Q41 17 65 24M19 29Q39 27 59 33M19 39Q44 37 65 44M19 50Q39 48 56 53M97 24Q123 16 142 19M97 35Q123 27 139 30M97 46Q122 39 142 41"
            stroke="#c4bafc"
          />
          <path d="M19 61Q39 59 65 66" stroke="#8bdcc4" />
        </g>
        <path d="M125 89v22l7-5 7 4V88" fill="#ffb983" />
      </g>
      <g transform="translate(240 176) rotate(7 52 28)" filter={g('f')}>
        <rect y="4" width="120" height="62" rx="18" fill="#4f37c4" />
        <rect width="120" height="62" rx="18" fill={g('e')} stroke="#d6caff" strokeWidth="2" />
        {[10, 15, 26, 14, 23, 36, 18, 30, 13, 18, 9].map((h, i) => (
          <rect key={i} x={18 + i * 8} y={31 - h / 2} width="4" height={h} rx="2" fill="#fff" />
        ))}
      </g>
      <g transform="translate(65 85) rotate(-15)" filter={g('f')}>
        <rect width="53" height="54" rx="16" fill="#48b5b3" />
        <rect width="53" height="50" rx="16" fill={g('d')} stroke="#ddfff1" strokeWidth="1.5" />
        <path d="M21 16q0-4 4-2l14 9q3 2 0 4l-14 9q-4 3-4-2Z" fill="#fff" />
      </g>
      <path d="M333 65q4 18 20 21-16 4-20 21-4-17-20-21 16-3 20-21" fill="#ffca78" />
      <path
        d="M56 176q2 12 14 14-12 2-14 14-3-12-14-14 11-2 14-14M282 16q2 8 9 9-7 2-9 10-2-8-9-10 7-1 9-9"
        fill="white"
      />
      <circle cx="376" cy="135" r="6.5" fill="#b7a6ff" />
      <circle cx="134" cy="41" r="4.5" fill="#9c89ef" />
    </svg>
  );
}
export function WaveIcon() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
      {[5, 13, 8, 18, 11, 5].map((h, i) => (
        <rect key={i} x={1 + i * 3.9} y={12 - h / 2} width="2.4" height={h} rx="1.2" />
      ))}
    </svg>
  );
}
