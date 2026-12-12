// Side-view exercise animations (set C). Format: see dev/ANIM_SPEC.md
window.ANIMS = Object.assign(window.ANIMS || {}, {
  'plank': {
    dur: 1800, thumb: 0,
    poses: [
      {hip:[130.8,147.1],neck:[176,138.5],head:[191.7,135.5],knee:[96.4,153.6],foot:[63,160],elbow:[176,165.5],hand:[201,166],toe:[5,9],focus:[146.8,148.1],cue:"Hold: straight line ears to heels, breathe",hold:600},
      {hip:[130.8,146.3],neck:[176,138.5],head:[191.7,135.5],knee:[96.4,153.6],foot:[63,160],elbow:[176,165.5],hand:[201,166],toe:[5,9],focus:[146.8,146.3],cue:"Brace abs, squeeze glutes, push floor away",hold:900},
    ],
    props: {},
  },
  'glute-bridge': {
    dur: 1300, thumb: 1,
    poses: [
      {hip:[108,163],neck:[62,164.5],head:[46,162],knee:[133.3,138.8],foot:[152,166],elbow:[89,166],hand:[113,166.5],focus:[104,158],cue:"Lower hips slowly, inhale",hold:250},
      {hip:[105.1,148.4],neck:[62,164.5],head:[46,163],knee:[137.9,136.2],foot:[152,166],elbow:[89,166],hand:[113,166.5],focus:[102.1,146.4],cue:"Drive through heels, squeeze glutes",hold:600},
    ],
    props: {},
  },
  'incline-pushup': {
    dur: 1300, thumb: 1,
    poses: [
      {hip:[147.8,109.4],neck:[177.3,74.2],head:[187.6,61.9],knee:[125.3,136.2],foot:[104,161.5],elbow:[187,99.3],hand:[196,122.5],toe:[8.2,5],focus:[181.9,78],cue:"Press away, body stays straight, exhale",hold:300},
      {hip:[164.9,131.1],neck:[206,110.5],head:[220.3,103.3],knee:[133.6,146.7],foot:[104,161.5],elbow:[180,103.3],hand:[196,122.5],toe:[5.6,7.8],focus:[208.7,115.9],cue:"Lower chest to the bench edge, elbows ~45°",hold:250},
    ],
    props: {"back":"<rect class=\"p-pad\" x=\"186\" y=\"126\" width=\"44\" height=\"9\" rx=\"3\"/><path class=\"p-frame\" d=\"M192 135 V169 M224 135 V169\"/><path class=\"p-frame-thin\" d=\"M188 169 H196 M220 169 H228\"/>"},
  },
  'pushup': {
    dur: 1200, thumb: 1,
    poses: [
      {hip:[143.3,133.4],neck:[185.2,114.5],head:[199.7,107.9],knee:[111.4,147.9],foot:[81.3,161.5],elbow:[182.5,141.2],hand:[180,166],toe:[5.3,8],focus:[187.6,119.9],cue:"Press up, body in one line, exhale",hold:300},
      {hip:[149.1,156.4],neck:[195,153],head:[211,151.8],knee:[114.2,159],foot:[81.3,161.5],elbow:[169.9,143.1],hand:[180,166],toe:[2.2,9.4],focus:[195.4,159],cue:"Lower as one unit, chest near floor",hold:200},
    ],
    props: {},
  },
  'dead-bug': {
    dur: 1500, thumb: 1,
    poses: [
      {hip:[122,163.5],neck:[76,164],head:[60,161.5],elbow:[77,137],hand:[78,112],elbowB:[77,137],handB:[78,112],knee:[123,128.5],foot:[156,128.5],kneeB:[123,128.5],footB:[156,128.5],toe:[3,-10],toeB:[3,-10],focus:[100,160],cue:"Return to start, low back pressed down",hold:150},
      {hip:[122,163.5],neck:[76,164],head:[60,161.5],elbow:[77,137],hand:[78,112],elbowB:[49,158],handB:[24,155.5],knee:[157,157],foot:[190,154.5],kneeB:[123,128.5],footB:[156,128.5],toe:[3,-10],toeB:[3,-10],focus:[100,160],cue:"Reach far arm back & opposite leg long, back flat",hold:450},
      {hip:[122,163.5],neck:[76,164],head:[60,161.5],elbow:[77,137],hand:[78,112],elbowB:[77,137],handB:[78,112],knee:[123,128.5],foot:[156,128.5],kneeB:[123,128.5],footB:[156,128.5],toe:[3,-10],toeB:[3,-10],focus:[100,160],cue:"Return to start, low back pressed down",hold:150},
      {hip:[122,163.5],neck:[76,164],head:[60,161.5],elbow:[49,158],hand:[24,155.5],elbowB:[77,137],handB:[78,112],knee:[123,128.5],foot:[156,128.5],kneeB:[157,157],footB:[190,154.5],toe:[3,-10],toeB:[3,-10],focus:[100,160],cue:"Switch sides, exhale, ribs down",hold:450},
    ],
    props: {},
  },
  'bird-dog': {
    dur: 1500, thumb: 1,
    poses: [
      {hip:[100,130.5],neck:[144,117],head:[159.3,112.3],knee:[100,165],foot:[67,166.5],elbow:[135.5,142.6],hand:[143,166.5],toe:[-10,2.5],focus:[118,127],cue:"Return to all fours under control",hold:150},
      {hip:[100,130.5],neck:[144,117],head:[159.3,112.3],knee:[100,165],foot:[67,166.5],elbow:[171,116],hand:[196,115],toe:[-10,2.5],focus:[90,128],elbowB:[135.5,142.6],handB:[143,166.5],kneeB:[65,130],footB:[32,129.5],toeB:[1,10],cue:"Reach arm forward, opposite leg back, hips level",hold:600},
      {hip:[100,130.5],neck:[144,117],head:[159.3,112.3],knee:[100,165],foot:[67,166.5],elbow:[135.5,142.6],hand:[143,166.5],toe:[-10,2.5],focus:[118,127],cue:"Return to all fours under control",hold:150},
      {hip:[100,130.5],neck:[144,117],head:[159.3,112.3],knee:[65,130],foot:[32,129.5],elbow:[135.5,142.6],hand:[143,166.5],toe:[1,10],focus:[90,128],elbowB:[171,116],handB:[196,115],kneeB:[100,165],footB:[67,166.5],toeB:[-10,2.5],cue:"Switch sides, keep back flat",hold:600},
    ],
    props: {},
  },
  'barbell-squat': {
    dur: 1500, thumb: 2,
    poses: [
      {hip:[116.6,98],neck:[120.8,52.2],head:[122.3,36.3],knee:[116.6,133],foot:[116,166],elbow:[103.5,72.8],hand:[116,55.8],focus:[132.6,95],cue:"Drive up, chest tall, exhale at top",hold:300},
      {hip:[103.7,107.8],neck:[126.4,67.8],head:[134.3,53.9],knee:[126.2,134.6],foot:[116,166],elbow:[102.1,79.5],hand:[120.5,69.1],focus:[119.7,104.8],cue:"Brace, break at hips and knees",hold:0},
      {hip:[99,138.3],neck:[126.5,101.5],head:[136.1,88.7],knee:[134,138.3],foot:[116,166],elbow:[100.9,110],hand:[120.5,102],focus:[115,135.3],cue:"Sit down & back to parallel, knees track toes",hold:250},
    ],
    props: {"back":"<path class=\"p-frame\" d=\"M156 169 V18 M156 59.8 h-9 v-6\"/><path class=\"p-frame-thin\" d=\"M162 118 h-18\"/><path class=\"p-frame-thin\" d=\"M148 169 h16\"/>","move":[{"svg":"<circle class=\"p-weight\" cx=\"116\" cy=\"55.8\" r=\"22\"/><circle class=\"p-weight\" cx=\"116\" cy=\"55.8\" r=\"15\"/><circle class=\"p-metal\" cx=\"116\" cy=\"55.8\" r=\"3\"/>","to":[[0,0],[4.6,13.3],[4.6,46.2]],"z":"back"}]},
  },
  'bench-press': {
    dur: 1700, thumb: 1,
    poses: [
      {hip:[128,131.5],neck:[82,131.5],head:[66,130],knee:[163,133.1],foot:[160,166],elbow:[82,104.5],hand:[82,79.5],toe:[11,3],focus:[92,124],cue:"Press up & slightly back over shoulders, exhale",hold:350},
      {hip:[128,131.5],neck:[82,131.5],head:[66,130],knee:[163,133.1],foot:[160,166],elbow:[100.5,150],hand:[99.5,124],toe:[11,3],focus:[92,124],cue:"Lower under control to mid-chest, elbows ~45-70°",hold:200},
    ],
    props: {"back":"<path class=\"p-frame\" d=\"M62 169 V52 M62 83.5 h12\"/><rect class=\"p-pad\" x=\"52\" y=\"137.5\" width=\"86\" height=\"8\" rx=\"3\"/><path class=\"p-frame\" d=\"M60 146 V169 M128 146 V169\"/><path class=\"p-frame-thin\" d=\"M54 169 H66 M122 169 H134\"/>","move":[{"svg":"<circle class=\"p-weight\" cx=\"82\" cy=\"79.5\" r=\"22\"/><circle class=\"p-weight\" cx=\"82\" cy=\"79.5\" r=\"15\"/><circle class=\"p-metal\" cx=\"82\" cy=\"79.5\" r=\"3\"/>","to":[[0,0],[17.5,44.5]],"z":"back"}]},
  },
  'deadlift': {
    dur: 1500, thumb: 0,
    poses: [
      {hip:[87.5,118.5],neck:[128,96.8],head:[142.1,89.2],knee:[119.2,133.4],foot:[114,166],elbow:[124.9,123.4],hand:[122,148],focus:[84.5,120.5],cue:"Lower: hips back, bar slides down thighs",hold:300},
      {hip:[90.6,108.1],neck:[124,76.5],head:[135.6,65.5],knee:[115.2,133],foot:[114,166],elbow:[122.4,103.2],hand:[121,128],focus:[86.6,112.1],cue:"Push the floor, bar close to legs",hold:0},
      {hip:[114,98],neck:[115,52],head:[115.5,36],knee:[114.5,132],foot:[114,166],elbow:[120,78],hand:[122.5,102.5],focus:[109,104],cue:"Stand tall, squeeze glutes, don't lean back",hold:400},
    ],
    props: {"move":[{"svg":"<circle class=\"p-weight\" cx=\"122\" cy=\"148\" r=\"22\"/><circle class=\"p-weight\" cx=\"122\" cy=\"148\" r=\"15\"/><circle class=\"p-metal\" cx=\"122\" cy=\"148\" r=\"3\"/>","to":[[0,0],[-1,-20],[0.5,-45.5]],"z":"back"}]},
  },
  'overhead-press': {
    dur: 1300, thumb: 2, viewBox: '-11 -16 282 206', // the bar goes above the default frame at lockout
    poses: [
      {hip:[116,98],neck:[116,52],knee:[116,132],foot:[116,166],head:[115,36],elbow:[129,76],hand:[127,50],focus:[118,56],cue:"Lower to front rack, elbows slightly forward",hold:350},
      {hip:[116,98],neck:[116,52],knee:[116,132],foot:[116,166],head:[112,36.5],elbow:[142.3,45.8],hand:[127,26],focus:[118,56],cue:"Press, move head back, glutes tight"},
      {hip:[116,98],neck:[116,52],knee:[116,132],foot:[116,166],head:[117,36],elbow:[122.2,25.7],hand:[118.5,1],focus:[118,56],cue:"Head through, lock out over midfoot",hold:350},
    ],
    props: {"move":[{"svg":"<circle class=\"p-weight\" cx=\"127\" cy=\"50\" r=\"12\"/><circle class=\"p-weight\" cx=\"127\" cy=\"50\" r=\"8\"/><circle class=\"p-metal\" cx=\"127\" cy=\"50\" r=\"2.4\"/>","to":[[0,0],[0,-24],[-8.5,-49]],"z":"back"}]},
  },
});
