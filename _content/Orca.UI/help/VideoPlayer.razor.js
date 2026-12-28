// Help > Video Player (VideoPlayer.razor). This sets the video's src, for a URL (play) or a picked file, so Blazor never
// does. Media events don't bubble, so they're listened for on the <video> itself and passed to .NET: its length and size
// once known, or the MediaError code. attach() returns an object whose dispose() removes the listeners when the page closes
let fileUrl = null;

// Frees the last picked file's blob: URL, so the file isn't held in memory once something else plays
function releaseFile() {
    if (fileUrl) {
        URL.revokeObjectURL(fileUrl);
        fileUrl = null;
    }
}

export function play(video, src) {
    releaseFile();
    video.src = src;
}

export function attach(video, input, owner) {
    const loaded = () => owner.invokeMethodAsync('OnLoaded', video.duration, video.videoWidth, video.videoHeight);
    const failed = () => {
        // An empty src (no video loaded yet) isn't an error worth showing
        if (video.getAttribute('src')) {
            owner.invokeMethodAsync('OnFailed', video.error ? video.error.code : 0);
        }
    };
    // A file on this computer plays from a blob: URL; nothing is uploaded
    const picked = () => {
        const file = input.files && input.files[0];
        if (!file) {
            return;
        }
        releaseFile();
        fileUrl = URL.createObjectURL(file);
        video.src = fileUrl;
        input.value = '';
        owner.invokeMethodAsync('OnFileOpened', file.name);
    };
    video.addEventListener('loadedmetadata', loaded);
    video.addEventListener('error', failed);
    input.addEventListener('change', picked);
    return {
        dispose() {
            video.removeEventListener('loadedmetadata', loaded);
            video.removeEventListener('error', failed);
            input.removeEventListener('change', picked);
            releaseFile();
        }
    };
}

// Full screen on the video, or back out of it
export async function toggleFullScreen(video) {
    if (document.fullscreenElement) {
        await document.exitFullscreen();
    } else if (video.requestFullscreen) {
        await video.requestFullscreen();
    }
}
