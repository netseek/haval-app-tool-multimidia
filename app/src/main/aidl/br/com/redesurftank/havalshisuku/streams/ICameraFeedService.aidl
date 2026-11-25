// ICameraFeedService.aidl — Impulse-internal: the Shizuku (root) user service behind the camera stream.
package br.com.redesurftank.havalshisuku.streams;

import android.os.ParcelFileDescriptor;

interface ICameraFeedService {
    // Transaction reserved by Shizuku so it can stop the user service.
    void destroy() = 16777114;
    /** Start qcarcam input 4 and return the read end of the frame stream (see CameraFeedService). */
    ParcelFileDescriptor open(int every) = 1;
    void close() = 2;
}
