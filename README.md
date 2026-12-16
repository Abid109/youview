# YouView

[![Download APK](https://img.shields.io/badge/⬇_Download-YouView.apk-ff1f2d?style=for-the-badge&logo=android&logoColor=white)](https://github.com/Abid109/youview/releases/latest/download/YouView.apk)

An Android video app inspired by the big video sites, with its own name and logo.

## Features
- Trending videos by category and country, search, channels, comments
- Plays YouTube videos inside the app with YouTube's official player
- No Shorts: videos of 3 minutes or less are hidden from every list
- Subscribe, like, save, history and comments, all kept on your phone (not sent to your YouTube account)
- Add videos from your phone
- Dark and light themes

## Install
1. Tap **Download APK** above.
2. Open the file and allow installing from your browser when Android asks.

## Turn on YouTube (once)
1. Go to <https://console.cloud.google.com> and create a project.
2. Enable **YouTube Data API v3**.
3. Under **Credentials**, create an **API key**. Set *API restrictions* to YouTube Data API v3 and leave
   *Application restrictions* as **None**.
4. Paste the key into the app.

The free quota is 10,000 units a day. A search costs about 101 units, so roughly 90 searches a day;
browsing costs much less. Don't commit your key to this repository.

## Notes
- If Android refuses to update the app, uninstall the old one first.
- Videos, thumbnails and comments come from YouTube. Using them is subject to the
  [YouTube Terms of Service](https://www.youtube.com/t/terms) and
  [Google Privacy Policy](https://policies.google.com/privacy). YouView is not made or endorsed by YouTube.
