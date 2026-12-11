package vn.nguyenvanquang.picad;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Nhận file DWG/DXF khi người dùng bấm "Mở bằng PiCAD" hoặc "Chia sẻ → PiCAD"
 * từ Zalo, trình quản lý file, Gmail... File được chép vào bộ nhớ tạm của app
 * rồi báo cho giao diện web qua sự kiện "file".
 */
@CapacitorPlugin(name = "PicadIntent")
public class PicadIntentPlugin extends Plugin {

    @Override
    public void load() {
        handle(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handle(intent);
    }

    /** Giữ cho tương thích: file được gửi qua sự kiện "file" (giữ lại tới khi giao diện sẵn sàng). */
    @PluginMethod
    public void getPending(PluginCall call) {
        call.resolve(new JSObject());
    }

    @SuppressWarnings("deprecation")
    private void handle(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            if (Build.VERSION.SDK_INT >= 33) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            else uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (uri == null) return;
        // không xử lý lại khi Activity được tạo lại (xoay màn hình...)
        intent.setAction(Intent.ACTION_MAIN);
        final Uri src = uri;
        new Thread(() -> {
            JSObject r = new JSObject();
            try {
                String name = displayName(src);
                File dir = new File(getContext().getCacheDir(), "incoming");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File out = new File(dir, "file-" + System.currentTimeMillis() + ".bin");
                ContentResolver cr = getContext().getContentResolver();
                try (InputStream in = cr.openInputStream(src); OutputStream os = new FileOutputStream(out)) {
                    if (in == null) throw new Exception("không mở được");
                    byte[] buf = new byte[1 << 16];
                    int n;
                    while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                }
                r.put("name", name);
                r.put("path", out.getAbsolutePath());
            } catch (Exception e) {
                r.put("error", "Không đọc được file: " + e.getMessage());
            }
            notifyListeners("file", r, true);
        }).start();
    }

    private String displayName(Uri uri) {
        String name = null;
        if ("content".equals(uri.getScheme())) {
            try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (Exception ignored) {}
        }
        if (name == null) name = uri.getLastPathSegment();
        if (name == null || name.isEmpty()) name = "ban-ve.dwg";
        int slash = name.lastIndexOf('/');
        return slash >= 0 ? name.substring(slash + 1) : name;
    }
}
