// The ffmpeg and ffprobe programs pdg runs. PDG_FFMPEG and PDG_FFPROBE name other executables
// (for example a build with libass when the one on PATH has none); without them the names on PATH are used.

export function ffmpegBin(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.PDG_FFMPEG;
  return value !== undefined && value.trim() !== '' ? value : 'ffmpeg';
}

export function ffprobeBin(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.PDG_FFPROBE;
  return value !== undefined && value.trim() !== '' ? value : 'ffprobe';
}
