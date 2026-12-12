// Side-view exercise animations (set B). Format: see dev/ANIM_SPEC.md
window.ANIMS = Object.assign(window.ANIMS || {}, {
  'goblet-squat': {
    dur: 1300, thumb: 2,
    poses: [
      {hip:[128,98],knee:[128,133],foot:[128,166],neck:[128,52],head:[128,36],elbow:[130.4,78.9],hand:[145,58.7],focus:[132,115.5],cue:"Stand tall, drive through heels",hold:250},
      {hip:[112,107.8],knee:[135.4,133.8],foot:[128,166],neck:[125.5,63.8],head:[129.3,48.3],elbow:[125.5,90.8],hand:[140.8,71.1],focus:[126.9,118.1],cue:"Chest up, knees track toes"},
      {hip:[108.5,135.6],knee:[143.5,136.9],foot:[128,166],neck:[133.6,97.1],head:[141.1,82.9],elbow:[131.2,124],hand:[146.9,104.5],focus:[129.8,132.3],cue:"Sit down between heels, inhale",hold:200},
    ],
    props: {
      move: [
        { svg: "<rect x=\"138\" y=\"55.7\" width=\"14\" height=\"6\" rx=\"1.5\" class=\"p-weight\"/><line x1=\"145\" y1=\"61.7\" x2=\"145\" y2=\"72.7\" class=\"p-bar\"/><rect x=\"138\" y=\"72.7\" width=\"14\" height=\"6\" rx=\"1.5\" class=\"p-weight\"/>", to: [[0,0],[-4.2,12.4],[1.9,45.8]], z: 'front' },
      ],
    },
  },
  'db-rdl': {
    dur: 1400, thumb: 2,
    poses: [
      {hip:[126,98.2],knee:[127.9,133.1],foot:[125,166],neck:[127.6,52.2],head:[128.2,36.2],elbow:[129.5,79.1],hand:[130.4,104.1],cue:"Squeeze glutes, stand tall",hold:250,focus:[122.8,114.2]},
      {hip:[112,102.3],knee:[128.4,133.2],foot:[125,166],neck:[133.6,61.7],head:[140.6,47.3],elbow:[134.6,88.6],hand:[135,113.6],cue:"Push hips back, back flat",focus:[114.6,116.6]},
      {hip:[102.2,110.7],knee:[129,133.2],foot:[125,166],neck:[138.5,82.4],head:[150.7,72.1],elbow:[138.9,109.4],hand:[138.9,134.4],cue:"Feel the hamstring stretch",hold:250,focus:[108.9,121.7]},
    ],
    props: {
      move: [
        { svg: "<circle cx=\"130.4\" cy=\"104.1\" r=\"6.5\" class=\"p-weight\"/><circle cx=\"130.4\" cy=\"104.1\" r=\"2\" class=\"p-metal\"/>", to: [[0,0],[4.6,9.5],[8.5,30.3]], z: 'front' },
      ],
    },
  },
  'db-bench-press': {
    dur: 1300, thumb: 2,
    poses: [
      {hip:[148,128.5],knee:[182.2,135.8],foot:[169,166],neck:[102,128.5],head:[86.2,125.7],elbow:[128.6,133.2],hand:[128.6,108.2],cue:"Lower to chest, inhale",hold:200,focus:[111.2,123.5]},
      {hip:[148,128.5],knee:[182.2,135.8],foot:[169,166],neck:[102,128.5],head:[86.2,125.7],elbow:[125.4,115],hand:[125.4,90],cue:"Press up and slightly back",focus:[111.2,123.5]},
      {hip:[148,128.5],knee:[182.2,135.8],foot:[169,166],neck:[102,128.5],head:[86.2,125.7],elbow:[105.8,101.8],hand:[106.6,76.8],cue:"Lock out over shoulders, exhale",hold:200,focus:[111.2,123.5]},
    ],
    props: {
      back: "<rect x=\"70\" y=\"134\" width=\"88\" height=\"6\" rx=\"3\" class=\"p-pad\"/><path d=\"M84 140V168M146 140V168M76 168H92M138 168H154\" class=\"p-frame\"/>",
      move: [
        { svg: "<circle cx=\"128.6\" cy=\"108.2\" r=\"6.5\" class=\"p-weight\"/><circle cx=\"128.6\" cy=\"108.2\" r=\"2\" class=\"p-metal\"/>", to: [[0,0],[-3.2,-18.2],[-22,-31.4]], z: 'front' },
      ],
    },
  },
  'db-row': {
    dur: 1200, thumb: 2,
    poses: [
      {hip:[110,101],knee:[124,133.1],foot:[126,166],kneeB:[111.2,136],footB:[78.2,136],toeB:[-9,1],neck:[154.4,89.1],head:[169.6,84.2],elbow:[155.4,116.1],hand:[154.9,141.1],elbowB:[166.6,113.2],handB:[177,135.9],cue:"Lower with control, full stretch",hold:200,focus:[138.5,88.6]},
      {hip:[110,101],knee:[124,133.1],foot:[126,166],kneeB:[111.2,136],footB:[78.2,136],toeB:[-9,1],neck:[154.4,89.1],head:[169.6,84.2],elbow:[133.7,106.4],hand:[132.4,131.4],elbowB:[166.6,113.2],handB:[177,135.9],cue:"Pull elbow back",focus:[138.5,88.6]},
      {hip:[110,101],knee:[124,133.1],foot:[126,166],kneeB:[111.2,136],footB:[78.2,136],toeB:[-9,1],neck:[154.4,89.1],head:[169.6,84.2],elbow:[127.6,86.3],hand:[126.3,111.2],elbowB:[166.6,113.2],handB:[177,135.9],cue:"Row to hip, squeeze back",hold:300,focus:[138.5,88.6]},
    ],
    props: {
      back: "<rect x=\"64\" y=\"139\" width=\"132\" height=\"7\" rx=\"3\" class=\"p-pad\"/><path d=\"M80 146V168M182 146V168M72 168H88M174 168H190\" class=\"p-frame\"/>",
      move: [
        { svg: "<line x1=\"145.9\" y1=\"141.1\" x2=\"163.9\" y2=\"141.1\" class=\"p-bar\"/><rect x=\"142.9\" y=\"135.6\" width=\"5\" height=\"11\" rx=\"1.5\" class=\"p-weight\"/><rect x=\"161.9\" y=\"135.6\" width=\"5\" height=\"11\" rx=\"1.5\" class=\"p-weight\"/>", to: [[0,0],[-22.5,-9.7],[-28.6,-29.9]], z: 'front' },
      ],
    },
  },
  'db-shoulder-press': {
    dur: 1300, thumb: 2,
    poses: [
      {hip:[108,131],knee:[142.9,133.4],foot:[148.3,166],neck:[104,85.2],head:[103.2,69.2],elbow:[119.5,107.3],hand:[119.5,82.3],cue:"Lower to shoulders, inhale",hold:200,focus:[108.1,86.6]},
      {hip:[108,131],knee:[142.9,133.4],foot:[148.3,166],neck:[104,85.2],head:[103.2,69.2],elbow:[130.1,78.2],hand:[130.1,53.2],cue:"Press straight up",focus:[110.2,80.8]},
      {hip:[108,131],knee:[142.9,133.4],foot:[148.3,166],neck:[104,85.2],head:[103.2,69.2],elbow:[106.8,58.3],hand:[107.2,33.3],cue:"Arms overhead, exhale",hold:200,focus:[105.6,76.8]},
    ],
    props: {
      back: "<rect x=\"-3.5\" y=\"-60\" width=\"7\" height=\"58\" rx=\"3\" class=\"p-pad\" transform=\"translate(99 137) rotate(-5)\"/><rect x=\"86\" y=\"136.5\" width=\"42\" height=\"6\" rx=\"3\" class=\"p-pad\"/><path d=\"M108 142.5V168M84 168H132M100 137L102 142.5\" class=\"p-frame\"/>",
      move: [
        { svg: "<circle cx=\"119.5\" cy=\"82.3\" r=\"6.5\" class=\"p-weight\"/><circle cx=\"119.5\" cy=\"82.3\" r=\"2\" class=\"p-metal\"/>", to: [[0,0],[10.6,-29.1],[-12.3,-49]], z: 'front' },
      ],
    },
  },
  'lateral-raise': {
    dur: 1300, thumb: 2,
    poses: [
      {hip:[127.3,98.1],knee:[129.7,133],foot:[128,166],neck:[132.9,52.5],head:[135.7,36.7],elbow:[133.8,79.5],hand:[133.8,104.5],cue:"Lower slowly",hold:200,focus:[134.4,49.9]},
      {hip:[127.3,98.1],knee:[129.7,133],foot:[128,166],neck:[132.9,52.5],head:[135.7,36.7],elbow:[152,71.6],hand:[167.4,91.3],cue:"Raise out, elbows soft",focus:[134.4,49.9]},
      {hip:[127.3,98.1],knee:[129.7,133],foot:[128,166],neck:[132.9,52.5],head:[135.7,36.7],elbow:[159.9,51.5],hand:[184.6,55],cue:"Shoulder height, pause",hold:300,focus:[134.4,49.9]},
    ],
    props: {
      move: [
        { svg: "<circle cx=\"133.8\" cy=\"104.5\" r=\"6.5\" class=\"p-weight\"/><circle cx=\"133.8\" cy=\"104.5\" r=\"2\" class=\"p-metal\"/>", to: [[0,0],[33.6,-13.2],[50.8,-49.5]], z: 'front' },
      ],
    },
  },
  'bicep-curl': {
    dur: 1100, thumb: 2,
    poses: [
      {hip:[127.9,98],knee:[129.2,133],foot:[128,166],neck:[128.7,52],head:[129.3,36.1],elbow:[127.3,79],hand:[129.1,104],cue:"Lower fully, elbows still",hold:150,focus:[133,66.9]},
      {hip:[127.9,98],knee:[129.2,133],foot:[128,166],neck:[128.7,52],head:[129.3,36.1],elbow:[127.3,79],hand:[151.9,83.4],cue:"Curl up, elbows pinned",focus:[133,66.9]},
      {hip:[127.9,98],knee:[129.2,133],foot:[128,166],neck:[128.7,52],head:[129.3,36.1],elbow:[127.3,79],hand:[137.5,56.2],cue:"Squeeze at the top",hold:250,focus:[133,66.9]},
    ],
    props: {
      move: [
        { svg: "<circle cx=\"129.1\" cy=\"104\" r=\"6.5\" class=\"p-weight\"/><circle cx=\"129.1\" cy=\"104\" r=\"2\" class=\"p-metal\"/>", to: [[0,0],[22.8,-20.6],[8.4,-47.8]], z: 'front' },
      ],
    },
  },
  'reverse-lunge': {
    dur: 1100, thumb: 2,
    poses: [
      {hip:[139.9,98],knee:[141.2,133],foot:[140,166],kneeB:[141.2,133],footB:[140,166],neck:[141.5,52.1],head:[142.7,36.1],elbow:[141.1,79.1],hand:[141.1,104.1],cue:"Push through front heel, step in",hold:300,focus:[140.5,111.5]},
      {hip:[125.3,102.1],knee:[141.7,133],foot:[140,166],kneeB:[114.5,135.4],footB:[85.9,151.9],toeB:[7,7],neck:[126.9,56.2],head:[128,40.2],elbow:[126.4,83.2],hand:[126.4,108.2],cue:"Step back, torso tall",focus:[133.5,113.6]},
      {hip:[108.4,127],knee:[142.9,133.1],foot:[140,166],kneeB:[111.5,161.9],footB:[78.7,157.9],toeB:[6,10],neck:[110,81.1],head:[111.1,65.1],elbow:[109.5,108.1],hand:[109.5,133.1],cue:"Lower back knee toward floor",hold:250,focus:[125.6,126.1]},
    ],
    props: {
      move: [
        { svg: "<line x1=\"132.1\" y1=\"104.1\" x2=\"150.1\" y2=\"104.1\" class=\"p-bar\"/><rect x=\"129.1\" y=\"98.6\" width=\"5\" height=\"11\" rx=\"1.5\" class=\"p-weight\"/><rect x=\"148.1\" y=\"98.6\" width=\"5\" height=\"11\" rx=\"1.5\" class=\"p-weight\"/>", to: [[0,0],[-14.7,4.1],[-31.6,29]], z: 'front' },
      ],
    },
  },
});
