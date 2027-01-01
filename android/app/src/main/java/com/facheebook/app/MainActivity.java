package com.facheebook.app;

import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NotificationSettingsPlugin.class);
        super.onCreate(savedInstanceState);
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                super.onPageLoaded(view);
                getBridge().executeOnMainThread(() -> {
                    view.getSettings().setSupportZoom(true);
                    view.getSettings().setTextZoom(100);
                    view.setInitialScale(100);
                    for (int i = 0; i < 20; i++) {
                        view.zoomOut();
                    }
                    view.evaluateJavascript(
                        "window.scrollTo(0,0); document.documentElement.scrollLeft=0; document.body.scrollLeft=0;",
                        null
                    );
                    view.getSettings().setSupportZoom(false);
                });
            }
        });
    }
}
