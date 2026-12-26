/** The gate filmed upright for phones and wide for computers: waiting, on a loop, then opening. */
export const GATE_FILMS = {
  tall: { wait: 'gate-tall-wait.mp4', open: 'gate-tall-open.mp4' },
  wide: { wait: 'gate-wide-wait.mp4', open: 'gate-wide-open.mp4' },
};

export const gateFilmFor = ({ width, height }) =>
  width / height < 0.8 ? GATE_FILMS.tall : GATE_FILMS.wide;
