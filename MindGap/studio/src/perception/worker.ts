import type { Request } from './api.ts';
import { respond } from './respond.ts';
import { speech } from './speech.ts';
import { photo } from './photo.ts';

type Job = Request & { kind: 'speech' | 'photo' };
self.onmessage = ({ data: { kind, base, file, hints } }: MessageEvent<Job>) =>
  respond(kind, (decode, progress) =>
    kind === 'speech' ? speech(file, base, decode, progress, hints) : photo(file, base, progress),
  );
