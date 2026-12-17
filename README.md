# Story Mode 0.8.0

A visual novel interface for SillyTavern 1.19.1 with direct typing, animated characters and portable character bundles.

## Install

For a manual installation, extract the StoryMode folder into data/default-user/extensions/ under your SillyTavern server. Use your own profile folder. If updating an existing installation, copy the four files into the existing extension folder, replacing the older files. Do not install a second copy. Restart the server and hard-refresh the browser.

## Import or export a character

1. Open Extensions > Story Mode > Character bundle and choose **Import .stc**. Select a trusted bundle. You can start without a character selected.
2. Confirm the name and expression count. This creates a new character, even if you already have one with the same name. SillyTavern stores the card on the server. Story Mode stores sprites in this browser and selects the new character.
3. Enter Story Mode. Choose a pose or turn on local emotion detection. Enable animation for blinking and timed mouth movement during TTS.
4. To export, open the desired solo character, save character edits and ensure it has a Story Mode sprite pack. Click **Export .stc**. The download contains the saved PNG character card including its portrait, the imported frames, emotion mappings and manual pose selection. Review card contents before sharing. Chats, API credentials from application settings, local voice settings and WebSocket configuration are excluded.

If storage fails after the server creates a card, check for that card before retrying. Use Import sprite pack to attach sprites to an existing character. Keep a backup before clearing site data. Reimporting a bundle creates a new card.

## STC v1

An .stc file is a ZIP with storymode.json, character.png and sprites/{index}/{slot}.png. The character card is a standard SillyTavern PNG with chara or ccv3 text metadata. The manifest includes format "storymode-character", version 1, name, card, expressions, mapping and manual. Each expression has a unique name and four frame paths ordered idle, talking, blink, talking blink. Missing optional frames use null. Mapping is an array of [emotion, expression] pairs. An empty manual string follows the detected emotion.

Use Story Mode's import button for .stc files. SillyTavern's standard character importer accepts the extracted character.png separately.

## Use a separate sprite pack

1. Open a solo character chat. The character card is separate from the sprite pack.
2. Expand Extensions > Story Mode. Under Character sprites select Import sprite pack. Choose ONE archive or select several loose PNGs together. Existing Character Expressions uploads are not migrated.
3. Enter Story Mode using the launch button. It enables the saved Visual Novel Mode setting if needed. Use Chat to return to history. Disable Visual Novel Mode in User Settings to leave both.
4. Choose a specific expression or use Follow emotion and enable Detect emotions with the local classifier. Without automatic detection, Follow emotion shows the neutral pose or first available state. If your state names differ, expand Map emotions to sprites.
5. Enable Animate blinks and TTS speech. Blinking works without audio. Mouth animation follows SillyTavern's tts_audio playback with timed frame changes. Enable TTS to hear speech.

## Import formats

- Mini 1.4 ZIP-based .veadomini with veadomini.yaml and per-state closed.png, open.png, closed_blink.png, open_blink.png. Imports the PNG frames only. Hotkeys, custom motion and transitions do not transfer. Other Mini formats and .veado are unsupported. The original ChainProtagonist.veadomini filename and state1 through state5 trigger the verified Chain mapping in that order: neutral, joy, anger, sadness, embarrassment.
- PNG ZIP or loose PNGs. Use neutral.png for a single still. Animated sets use joy-1.png (idle), joy-2.png (talk), joy-3.png (blink), joy-4.png (talk and blink). Only the first frame is required. Original filenames such as happy1-0000.png also work. Happy, mad, sad and shy map to joy, anger, sadness and embarrassment. For other packs, choose the desired expression manually or assign the five emotion mappings.
- Limits are 100 files, 40 expressions, 32 MiB per image, 192 MiB total, 8192 px per side and 180 million total pixels. Import trusted packs only.

## Storage and privacy

Sprite data is stored in IndexedDB in this browser, keyed by account library and character avatar filename. Chats for that character share the pack. Other devices, browsers, ports or character filenames may require reimporting. Keep the original files. Clearing browser site data removes saved packs. Remove saved pack does not delete source files. Group chats do not render Story Mode sprites.

Automatic detection is optional. When enabled it sends up to 2,000 characters of the latest visible character reply to SillyTavern's local classification endpoint. The server may need to download a model. Unmatched labels fall back to neutral or the first pose. Manual selection overrides detection.

## Optional veadotube mini bridge

Start the mini WebSocket server and enter its actual local port under veadotube mini. Connect and verify state mappings. Reconnect after changing avatars or refreshing. Only state commands go to the local socket. Configure audio separately in mini. Direct import requires no bridge.

## Dialogue

Click dialogue or Next to advance. Click the final page to focus the native input, or type at any time. Quotes indicate speech, *actions* are italic, (thoughts) are lavender and **emphasis** is bold. Toggle formatting or adjust size and panel opacity in the drawer. Reset appearance restores 20 px and 85%.

Display filters hide common reasoning tags, instruction blocks, choice metadata and labeled menus on both sides. They never edit stored chats. Ordinary prose can still contain echoed instructions.

