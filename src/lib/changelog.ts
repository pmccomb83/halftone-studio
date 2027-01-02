export type ChangelogGroup = {
  title: string;
  items: string[];
};

export type ChangelogEntry = {
  version: string;
  date: string;
  title: string;
  summary: string;
  groups: ChangelogGroup[];
};

/** Release notes, newest first. Backfilled from the project history. */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.14.0',
    date: '2027-01-02',
    title: 'Folder import and a new track for Studio imports',
    summary:
      'Import a folder of audio files into the Library as a new song, and add imported audio files to their own new track in the Studio.',
    groups: [
      {
        title: 'Library',
        items: [
          'Import a folder of audio files with Import song. Each audio file becomes a separate track.',
        ],
      },
      {
        title: 'Studio',
        items: [
          'Create a new track automatically when you import an audio file from Add track > Import.',
        ],
      },
    ],
  },
  {
    version: '1.13.0',
    date: '2027-01-02',
    title: 'Tempo-matched clips and saved loop',
    summary:
      'Recorded clips now follow the song tempo, and the loop setting saves with the song.',
    groups: [
      {
        title: 'Studio',
        items: [
          'Adjust recorded and imported audio clips to match the song tempo when you change the tempo, keeping their pitch.',
          'Save the loop range and on/off state with the song, and restore it on load, export, import, and undo.',
        ],
      },
    ],
  },
  {
    version: '1.12.0',
    date: '2027-01-01',
    title: 'More effects, master EQ, and drum edits',
    summary:
      'Tracks and the master bus now have a full EQ, effect chains can be saved and bounced, input gain works better, and drum beats stay gapless through edits.',
    groups: [
      {
        title: 'Effects',
        items: [
          'Add Overdrive and Fuzz effects.',
          'Save, apply, and delete your own effect chains, copy and paste a chain, and compare two chains with A/B.',
          'Give the EQ a low cut, low shelf, three sweepable mid bands with width, high shelf, and high cut.',
          'Add tempo sync to the delay, a wet/dry mix and level meter to effects, and a Bounce to audio button.',
          'Give the master bus the same full EQ as tracks, with all controls under Full EQ in the Master dialog.',
          'Automate track volume, pan, and effect controls over time.',
          'Keep playback running while you edit clips, with effect tails at the end.',
        ],
      },
      {
        title: 'Input',
        items: [
          'Mix stereo input devices to mono, so a guitar on one channel reads the right level.',
          'Show a Clip badge on the input meter when the input is too hot.',
          'Make auto input gain set the gain on its own and aim for a lower level to stop clipping.',
          'Let the manual input gain go down to -36 dB, with a curved slider that centers 0 dB.',
          'Fix input distortion caused by auto gain pumping and clipping.',
        ],
      },
      {
        title: 'Drums',
        items: [
          'Keep joined drum beats gapless when you change tempo or time signature, or split or trim a beat.',
          'End trimmed and split drum beats at the cut edge with a short fade.',
          'Duplicate and paste drum beats like audio clips, and snap moved and pasted beats to the step grid.',
        ],
      },
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-31',
    title: 'Track effects',
    summary:
      'Add built-in track effects, and fix the Audio setup device dropdowns.',
    groups: [
      {
        title: 'Changes',
        items: [
          'Add built-in track effects: EQ, compressor, distortion, delay, reverb and amp.',
          'Fix the Audio setup input and output device dropdowns.',
        ],
      },
    ],
  },
  {
    version: '1.10.0',
    date: '2026-12-31',
    title: 'Phone Studio layout and desktop update fix',
    summary:
      'The Studio now fits phone screens better, with one-line transport controls, a smaller record button, and a drum grid that scrolls sideways. The desktop app update button works again after the repository rename.',
    groups: [
      {
        title: 'Studio on phones',
        items: [
          'Keep the Studio transport on one line on phones, centered with space between its groups.',
          'Make the record button smaller, make the key dropdown only as wide as three characters, and match the tempo field height to the key select.',
          'Make the drum grid scroll sideways with a sticky voice column, and let fingers scroll it instead of painting hits.',
          'Keep the drum beat cells the desktop size on phones, and make the add and remove buttons easier to hit.',
          'Fix the Studio layout on phone screens from 320 to 390 pixels wide.',
          'Hide the Offline ready badge on phones, and use the sans font for the song title.',
          'Allow clearing the track volume and pan fields, and typing 0 in them.',
          'Make the Add track button only as wide as its content.',
        ],
      },
      {
        title: 'Interface',
        items: [
          'Use shadcn/ui components for the interface.',
          'Make the site header span the full width on wide screens.',
          'Style the track volume and pan inputs like the track name.',
        ],
      },
      {
        title: 'Desktop app',
        items: [
          'Fix the desktop update button after the repository rename to pmccomb83/halftone-studio.',
          'Use the new repository name for release, update, and issue links, and read the repository URL from package.json.',
        ],
      },
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-30',
    title: 'Music player and playlists',
    summary:
      'The Library now has a music player. Play any song on its own, or make a playlist and play your songs in a row.',
    groups: [
      {
        title: 'Music player',
        items: [
          'Play a single song from its card in the song library.',
          'Create playlists, name them, and pick the songs in each one.',
          'Play a playlist from start to finish, with previous, next, and seek controls.',
          'Keep playlists on this device and delete them when you no longer need them.',
        ],
      },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-30',
    title: 'Compact Studio page and mobile layout',
    summary:
      'The Studio page is more compact and easier to use on a phone, with a smaller header, groupable track controls, and a mobile drum editor.',
    groups: [
      {
        title: 'Studio layout',
        items: [
          'Group the metronome, timing, key, and time signature in the header, and move the rewind, play, stop, loop, and record buttons to the header.',
          'Show the stop button only when the song is playing or recording.',
          'Move the Add track button to the Tracks column header and make it a drop-down menu with Blank, Import, and Drum track.',
          'Group the mute and solo buttons to the left of the track menu and add a pan dial with manual volume and pan entry.',
          'Move clip actions into a right-click menu on desktop and a long-press menu on mobile.',
          'Remove the Insert Effect section, plugin import, the Track Levels heading, and the song track and clip counts.',
          'Make all modals draggable by their header.',
        ],
      },
      {
        title: 'Mobile',
        items: [
          'Show a mobile drum editor with 8-step rows, voice names beside each row, and larger step cells.',
          'Make the mobile track controls, inputs, and sliders smaller to fit phone screens.',
          'Add safe-area padding for notch and home-bar phones.',
          'Block page zoom, tap highlights, long-press menus, and text selection in the Studio.',
          'Add a mobile track layout and keep the Studio transport on one line.',
        ],
      },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-29',
    title: 'Sticky header and menu placement',
    summary:
      'The header now stays at the top when a page scrolls, and the drop-down menu button is to the left of the logo on every page.',
    groups: [
      {
        title: 'Improvements',
        items: [
          'Keep the header at the top of the page when you scroll.',
          'Place the drop-down menu button to the left of the logo on every page.',
          'Open drop-down menus to the right of the menu button so they stay on screen.',
        ],
      },
      {
        title: 'Fixes',
        items: ['Keep the Studio logo on the left in the mobile header.'],
      },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-29',
    title: 'Header buttons on every page',
    summary:
      'The Install app and Download desktop app buttons now show on every non-Studio page, and the Library page menu stays in line with its heading.',
    groups: [
      {
        title: 'Features',
        items: ['Show the Install app and Download desktop app buttons on the Library, Download, Changelog, and About pages.'],
      },
      {
        title: 'Fixes',
        items: [
          'Keep the page menu on the Library heading line and align its drop-down menu to stay on screen.',
          'Align the Library page menu to the right edge of the header.',
        ],
      },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-29',
    title: 'Input gain in Audio setup',
    summary:
      'The input gain slider and the Auto gain toggle now live in the Audio setup dialog.',
    groups: [
      {
        title: 'Improvements',
        items: [
          'Move the input gain slider and the Auto gain toggle from the transport bar into the input card of the Audio setup dialog.',
        ],
      },
    ],
  },
  {
    version: '1.4.2',
    date: '2026-12-29',
    title: 'Page menu cleanup',
    summary: 'The Changelog link is removed from the page menu. Open the changelog from the About page.',
    groups: [
      {
        title: 'Improvements',
        items: ['Remove the Changelog link from the page menu. Open the changelog from the About page.'],
      },
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-28',
    title: 'Mobile Library header',
    summary: 'The Download desktop app link no longer shows on the Library page on mobile.',
    groups: [
      {
        title: 'Fixes',
        items: ['Hide the Download desktop app link on the Library page on mobile.'],
      },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-28',
    title: 'Desktop app updates',
    summary:
      'The native desktop app checks for updates on load and can install a new version from the About page.',
    groups: [
      {
        title: 'Features',
        items: [
          'Check for a newer desktop app version when the app loads.',
          'Show a new version number and an Update button on the About page when an update is available.',
          'Add a Check for updates button on the About page.',
          'Show download progress while the update downloads.',
          'Make the downloaded Linux AppImage runnable before it opens.',
        ],
      },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-28',
    title: 'Page menu and About page',
    summary:
      'The Library, Download, Changelog, and About pages now share one page menu, and the page footers are gone.',
    groups: [
      {
        title: 'Improvements',
        items: [
          'Add a page drop-down menu to the Library, Download, Changelog, and About pages.',
          'Move the page links and the GitHub link into the page menu.',
          'Add an About page with the app version, project story, and links to FreeBuff and GitHub Issues.',
          'Remove the page footers from every page.',
        ],
      },
    ],
  },
  {
    version: '1.2.1',
    date: '2026-12-28',
    title: 'Install app button',
    summary: 'The Install app button now shows in desktop browsers when the app is not installed.',
    groups: [
      {
        title: 'Fixes',
        items: [
          'Show the Install app button on the Library page in desktop browsers.',
          'Hide the Install app button when the app is already installed as a PWA or runs as the native desktop app.',
        ],
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-27',
    title: 'Studio menu',
    summary:
      'Undo, redo, notes, history, audio setup, mastering, save, and exports now live in one drop-down menu.',
    groups: [
      {
        title: 'Improvements',
        items: [
          'Add a studio drop-down menu at the top right of the header.',
          'Move undo, redo, notes, history, save, exports, and Close into the menu.',
          'Add Export master and Export song to the menu.',
          'Move Audio setup into the menu.',
          'Add a Mastering item to the menu that opens the mastering chain in a modal.',
          'Show Audio setup in a modal, with only the input and output cards.',
        ],
      },
    ],
  },
  {
    version: '1.1.1',
    date: '2026-12-27',
    title: 'GitHub link',
    summary: 'A link to the source code on the Library page.',
    groups: [
      {
        title: 'Improvements',
        items: ['Add a GitHub link to the source repository on the Library page.'],
      },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-27',
    title: 'Changelog page',
    summary: 'Release notes in the app, plus small Library page updates.',
    groups: [
      {
        title: 'Features',
        items: [
          'Add a changelog page at /changelog with a link from the Library page.',
          'Show the app version number in the footer of each page.',
        ],
      },
      {
        title: 'Improvements',
        items: [
          'Show the Install app button on the Library page on mobile.',
          'Always show the Install app label, including on narrow screens.',
          'Place the Install app button directly above the Download desktop app link.',
        ],
      },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-27',
    title: 'Initial release',
    summary: 'The first full release of Halftone Studio for the web, Windows, macOS, and Linux.',
    groups: [
      {
        title: 'Studio',
        items: [
          'Song library to create, open, import, and delete songs stored on your device.',
          'Multitrack recording with input and output device choice, monitoring, and auto input gain.',
          'Metronome with tap tempo, volume, sound choice, count-in, and a saved on/off state per song.',
          'Timeline arrangement to move, trim, split, duplicate, and delete clips, move clips across tracks, and reorder tracks.',
          'Track volume, pan, mute, and solo, plus undo and redo with keyboard shortcuts.',
          'Audio import for WAV, MP3, M4A, OGG, and FLAC files.',
          'Notes and lyrics that save with each song and its versions.',
          'Song key transpose and tempo control that keeps drum clips on the beat.',
          'Drum machine with 12 sample kits, step grid, patterns, bars, time signatures, fills, and humanize.',
          'FX rack with insert effects for tracks and the master bus, plus custom AudioWorklet plug-in import.',
          'Mastering chain with tone, warmth, glue, output gain, peak ceiling, and five presets.',
          'Loudness meters for integrated LUFS and peak level, with Auto master targets.',
        ],
      },
      {
        title: 'Saving, export, and apps',
        items: [
          '16-bit and 24-bit WAV export at 44.1 or 48 kHz for the full mix or a single track.',
          'Song ZIP export with stems, project file, notes and lyrics, and version history.',
          'Song ZIP import that restores tracks, clips, notes, master settings, and versions.',
          'Manual save with an optional comment and a version history you can restore from.',
          'Installable PWA with offline use and a desktop app for Windows, macOS, and Linux.',
          'Download page at /download that detects your operating system and links to GitHub Releases.',
          'Open source under the MIT License.',
        ],
      },
    ],
  },
];
