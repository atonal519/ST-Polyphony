function smooth(value:number) {
  const t=Math.max(0,Math.min(1,value));
  return t*t*(3-2*t);
}

export const folderStep=.278;

/** Distances are in folders, coordinates in percent of the overview. */
export function smellFolderPose(distance:number) {
  const depth=Math.abs(distance);
  const near=Math.min(depth,1),far=Math.max(0,depth-1);
  const y=near*(30.5-4.2*near*near)+far*(16.65-.25*far);
  return {
    x:14.9+21.1*Math.exp(-1.22*depth*depth),
    y:50+Math.sign(distance)*y,
    scale:.408+.374*Math.exp(-1.81*depth*depth)+.218*Math.exp(-.44*depth*depth),
    opacity:smooth((2.78-depth)/.65),
    visible:depth<2.78,
    readout:smooth((.5-depth)/.29),
  };
}

export function folderOpening(distance:number) {
  return 1-smooth((Math.abs(distance)-.04)/.48);
}

/** The back straightens first. The inserts rise after the front has tilted away. */
export function folderLayers(progress:number) {
  return {
    '--raise':smooth((progress-.003)/.63),
    '--tip':smooth((progress-.10)/.76),
    '--mouth':smooth((progress-.28)/.59),
    '--leaf':smooth((progress-.35)/.59),
    '--lift':smooth((progress-.46)/.54),
    '--bmx-caption':1-smooth((progress-.11)/.26),
    '--mark':smooth((progress-.41)/.28),
  };
}

/** Critical damping, sampled in elapsed milliseconds so a new gesture can inherit the velocity. */
export function folderSpring(from:number,to:number,velocity:number,elapsed:number) {
  const rate=.016,offset=from-to;
  const speed=Math.sign(velocity)*Math.min(Math.abs(velocity),.017);
  const slope=speed+rate*offset;
  const decay=Math.exp(-rate*elapsed);
  return {
    position:to+(offset+slope*elapsed)*decay,
    velocity:(speed-rate*slope*elapsed)*decay,
  };
}
