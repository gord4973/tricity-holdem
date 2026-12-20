export type ManualPin = {
  featureId: string
  helpTarget: string
  x: number
  y: number
}

export type ManualDiagram = {
  id: string
  title: string
  image: string
  pins: ManualPin[]
}

export const MANUAL_DIAGRAMS: ManualDiagram[] = [
  {
    "id": "console-overview",
    "title": "Full Console Map",
    "image": "/manual/console-overview.png",
    "pins": [
      {
        "featureId": "guided-mode",
        "helpTarget": "guided-mode",
        "x": 15.7,
        "y": 2
      },
      {
        "featureId": "pro-mode",
        "helpTarget": "pro-mode",
        "x": 19.7,
        "y": 2
      },
      {
        "featureId": "quantize",
        "helpTarget": "quantize",
        "x": 69.7,
        "y": 2
      },
      {
        "featureId": "keys-toggle",
        "helpTarget": "keys-toggle",
        "x": 74.2,
        "y": 2
      },
      {
        "featureId": "library",
        "helpTarget": "library",
        "x": 78.5,
        "y": 2
      },
      {
        "featureId": "routing",
        "helpTarget": "routing",
        "x": 83.3,
        "y": 2
      },
      {
        "featureId": "record",
        "helpTarget": "record",
        "x": 88.1,
        "y": 2
      },
      {
        "featureId": "guide",
        "helpTarget": "guide",
        "x": 92.5,
        "y": 2
      },
      {
        "featureId": "manual",
        "helpTarget": "manual",
        "x": 97,
        "y": 2
      },
      {
        "featureId": "track-readout",
        "helpTarget": "readout-a",
        "x": 17.6,
        "y": 8.1
      },
      {
        "featureId": "pitch-fader",
        "helpTarget": "pitch-a",
        "x": 2.2,
        "y": 26.1
      },
      {
        "featureId": "platter",
        "helpTarget": "platter-a",
        "x": 14.8,
        "y": 26.1
      },
      {
        "featureId": "play",
        "helpTarget": "play-a",
        "x": 32.3,
        "y": 23.2
      },
      {
        "featureId": "platter",
        "helpTarget": "platter-b",
        "x": 85.2,
        "y": 26.1
      },
      {
        "featureId": "play",
        "helpTarget": "play-b",
        "x": 71.9,
        "y": 23.2
      },
      {
        "featureId": "harmonic-match",
        "helpTarget": "harmonic",
        "x": 50,
        "y": 6.6
      },
      {
        "featureId": "waveforms",
        "helpTarget": "waveforms",
        "x": 50,
        "y": 34.7
      },
      {
        "featureId": "crossfader",
        "helpTarget": "crossfader",
        "x": 50,
        "y": 64.7
      },
      {
        "featureId": "fx-1",
        "helpTarget": "fx-1",
        "x": 42.8,
        "y": 76.4
      },
      {
        "featureId": "fx-2",
        "helpTarget": "fx-2",
        "x": 57.2,
        "y": 76.4
      },
      {
        "featureId": "master",
        "helpTarget": "master",
        "x": 50.7,
        "y": 91.4
      },
      {
        "featureId": "automix",
        "helpTarget": "automix",
        "x": 59.3,
        "y": 91.4
      },
      {
        "featureId": "stems",
        "helpTarget": "stems-a",
        "x": 17.6,
        "y": 51.5
      },
      {
        "featureId": "performance-pads",
        "helpTarget": "pads-a",
        "x": 17.6,
        "y": 82.4
      },
      {
        "featureId": "channel-fader",
        "helpTarget": "vol-a",
        "x": 33,
        "y": 57.3
      }
    ]
  },
  {
    "id": "deck-controls",
    "title": "Deck Map",
    "image": "/manual/deck-controls.png",
    "pins": [
      {
        "featureId": "track-readout",
        "helpTarget": "readout-a",
        "x": 50,
        "y": 3.8
      },
      {
        "featureId": "pitch-fader",
        "helpTarget": "pitch-a",
        "x": 5.1,
        "y": 23.1
      },
      {
        "featureId": "platter",
        "helpTarget": "platter-a",
        "x": 41.7,
        "y": 23.1
      },
      {
        "featureId": "cue",
        "helpTarget": "cue-a",
        "x": 80.5,
        "y": 20
      },
      {
        "featureId": "play",
        "helpTarget": "play-a",
        "x": 92.7,
        "y": 20
      },
      {
        "featureId": "sync",
        "helpTarget": "sync-a",
        "x": 80.5,
        "y": 23.1
      },
      {
        "featureId": "tap",
        "helpTarget": "tap-a",
        "x": 92.7,
        "y": 23.1
      },
      {
        "featureId": "clone",
        "helpTarget": "clone-a",
        "x": 86.6,
        "y": 26.1
      },
      {
        "featureId": "beat-jump",
        "helpTarget": "jumps-a",
        "x": 50,
        "y": 40.5
      },
      {
        "featureId": "auto-loop",
        "helpTarget": "loops-a",
        "x": 50,
        "y": 43.3
      },
      {
        "featureId": "loop-in",
        "helpTarget": "loop-in-a",
        "x": 9.3,
        "y": 45.9
      },
      {
        "featureId": "loop-out",
        "helpTarget": "loop-out-a",
        "x": 25.6,
        "y": 45.9
      },
      {
        "featureId": "loop-resize",
        "helpTarget": "loop-resize-a",
        "x": 41.9,
        "y": 45.9
      },
      {
        "featureId": "reloop",
        "helpTarget": "reloop-a",
        "x": 74.4,
        "y": 45.9
      },
      {
        "featureId": "loop-exit",
        "helpTarget": "loop-exit-a",
        "x": 90.7,
        "y": 45.9
      },
      {
        "featureId": "stems",
        "helpTarget": "stems-a",
        "x": 50,
        "y": 49.9
      },
      {
        "featureId": "trim",
        "helpTarget": "trim-a",
        "x": 9.7,
        "y": 57.2
      },
      {
        "featureId": "eq",
        "helpTarget": "eq-a",
        "x": 26.9,
        "y": 57.2
      },
      {
        "featureId": "eq-kill",
        "helpTarget": "kill-a",
        "x": 26.9,
        "y": 60.7
      },
      {
        "featureId": "filter",
        "helpTarget": "filter-a",
        "x": 78.3,
        "y": 57.2
      },
      {
        "featureId": "channel-fader",
        "helpTarget": "vol-a",
        "x": 94.7,
        "y": 55.9
      },
      {
        "featureId": "channel-cue",
        "helpTarget": "channel-cue-a",
        "x": 94.7,
        "y": 60.7
      },
      {
        "featureId": "pad-modes",
        "helpTarget": "pad-modes-a",
        "x": 50,
        "y": 63.5
      },
      {
        "featureId": "performance-pads",
        "helpTarget": "pads-a",
        "x": 50,
        "y": 82.3
      },
      {
        "featureId": "pitch-range",
        "helpTarget": "pitch-range-a",
        "x": 60.3,
        "y": 5.7
      },
      {
        "featureId": "key-lock",
        "helpTarget": "key-lock-a",
        "x": 65.8,
        "y": 5.7
      },
      {
        "featureId": "slip",
        "helpTarget": "slip-a",
        "x": 73.8,
        "y": 5.7
      },
      {
        "featureId": "brake",
        "helpTarget": "brake-a",
        "x": 83.1,
        "y": 5.7
      }
    ]
  },
  {
    "id": "mixer-fx",
    "title": "Center Mixer & FX Map",
    "image": "/manual/mixer-fx.png",
    "pins": [
      {
        "featureId": "harmonic-match",
        "helpTarget": "harmonic",
        "x": 50,
        "y": 2
      },
      {
        "featureId": "waveforms",
        "helpTarget": "waveforms",
        "x": 50,
        "y": 31.7
      },
      {
        "featureId": "waveform-zoom",
        "helpTarget": "zoom",
        "x": 50,
        "y": 4.8
      },
      {
        "featureId": "crossfader",
        "helpTarget": "crossfader",
        "x": 50,
        "y": 63.4
      },
      {
        "featureId": "crossfader-curves",
        "helpTarget": "curves",
        "x": 50,
        "y": 66.3
      },
      {
        "featureId": "crossfader-reverse",
        "helpTarget": "reverse",
        "x": 86.6,
        "y": 66.3
      },
      {
        "featureId": "fx-1",
        "helpTarget": "fx-1",
        "x": 25.6,
        "y": 75.7
      },
      {
        "featureId": "fx-2",
        "helpTarget": "fx-2",
        "x": 74.4,
        "y": 75.7
      },
      {
        "featureId": "cue-pfl",
        "helpTarget": "cue-pfl",
        "x": 20.8,
        "y": 91.5
      },
      {
        "featureId": "cue-mix",
        "helpTarget": "cue-mix",
        "x": 11.8,
        "y": 95.5
      },
      {
        "featureId": "cue-level",
        "helpTarget": "cue-level",
        "x": 29.9,
        "y": 95.5
      },
      {
        "featureId": "master",
        "helpTarget": "master",
        "x": 52.5,
        "y": 91.5
      },
      {
        "featureId": "automix",
        "helpTarget": "automix",
        "x": 81.7,
        "y": 91.5
      }
    ]
  },
  {
    "id": "topbar-drawers",
    "title": "Top Bar & Drawers",
    "image": "/manual/topbar-drawers.png",
    "pins": [
      {
        "featureId": "guided-mode",
        "helpTarget": "guided-mode",
        "x": 15.7,
        "y": 1.8
      },
      {
        "featureId": "pro-mode",
        "helpTarget": "pro-mode",
        "x": 19.7,
        "y": 1.8
      },
      {
        "featureId": "quantize",
        "helpTarget": "quantize",
        "x": 69.7,
        "y": 1.8
      },
      {
        "featureId": "keys-toggle",
        "helpTarget": "keys-toggle",
        "x": 74.2,
        "y": 1.8
      },
      {
        "featureId": "library",
        "helpTarget": "library",
        "x": 78.5,
        "y": 1.8
      },
      {
        "featureId": "routing",
        "helpTarget": "routing",
        "x": 83.3,
        "y": 1.8
      },
      {
        "featureId": "record",
        "helpTarget": "record",
        "x": 88.1,
        "y": 1.8
      },
      {
        "featureId": "guide",
        "helpTarget": "guide",
        "x": 92.5,
        "y": 1.8
      },
      {
        "featureId": "manual",
        "helpTarget": "manual",
        "x": 97,
        "y": 1.8
      },
      {
        "featureId": "library-search",
        "helpTarget": "library-search",
        "x": 50,
        "y": 18.9
      },
      {
        "featureId": "onedrive",
        "helpTarget": "onedrive",
        "x": 15,
        "y": 14.5
      }
    ]
  }
]
