# Help videos

Short how-to videos for the Guides pages (/guides). Nothing here is shown until a guide points to it.

To add one:

1. Save the video as `<slug>.mp4` (H.264 video, AAC audio) or `.webm` in this folder, for example `brands-book.mp4`. Use letters, numbers and dashes only. Keep it small: a minute or two at 720p.
2. Optionally add a still picture to show before it plays, `<slug>.jpg` (or .png / .webp).
3. In `src/lib/guides.json` and `src/lib/guides.ar.json`, add to the section (or the whole guide):

   ```json
   "video": { "src": "/help-videos/brands-book.mp4", "poster": "/help-videos/brands-book.jpg", "durationSec": 75 }
   ```

   The Arabic guide can point to its own Arabic video.

The guide page then shows a player with controls that loads nothing until the reader presses play. Only files under `/help-videos/` are shown.

These files are copied into the website build as they are and served from the site itself (nginx, with byte ranges for seeking), so the pages' security rules (`media-src 'self'`) allow them. Don't put anything private here: everything in this folder is public.
