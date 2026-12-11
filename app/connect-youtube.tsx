import BackIcon from "@/assets/app-icons/chevron-left.svg";
import { useYouTubeAuthStore } from "@/src/store/useYouTubeAuthStore";
import { useRouter } from "expo-router";
import { useRef, useState, type ElementRef } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

const LOGIN_URL =
  "https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube" +
  "&prompt=select_account&continue=https%3A%2F%2Fmusic.youtube.com%2F";

/**
 * Read `ytcfg.data_` from the loaded Music page. The page config is the only
 * place `SESSION_INDEX` (authUser), `DATASYNC_ID`, `VISITOR_DATA` and the live
 * client version are exposed together. The poll handles the SPA taking a moment
 * to hydrate after the redirect from Google.
 */
const READ_CONFIG = `
(function () {
  var tries = 0;
  function send() {
    tries++;
    try {
      var d = (window.ytcfg && window.ytcfg.data_) || {};
      if (d.LOGGED_IN || tries >= 20) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'ytcfg',
          authUser: String(d.SESSION_INDEX != null ? d.SESSION_INDEX : 0),
          dataSyncId: d.DATASYNC_ID || '',
          visitorData: d.VISITOR_DATA || '',
          clientVersion: d.INNERTUBE_CLIENT_VERSION || '',
          loggedIn: !!d.LOGGED_IN
        }));
        return;
      }
    } catch (e) {}
    if (tries < 20) setTimeout(send, 500);
  }
  send();
})();
true;
`;

export default function ConnectYouTubeScreen() {
  const router = useRouter();
  // `WebView` is a function component; the ref type is its imperative handle
  // (`injectJavaScript`), not the component itself.
  const webRef = useRef<ElementRef<typeof WebView>>(null);
  const connect = useYouTubeAuthStore((state) => state.connect);
  const connecting = useYouTubeAuthStore((state) => state.connecting);
  const error = useYouTubeAuthStore((state) => state.error);
  const clearError = useYouTubeAuthStore((state) => state.clearError);

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string | null>(null);
  const submitting = useRef(false);

  const handleNavigation = (nav: WebViewNavigation) => {
    // Only read ytcfg once the browser is back on the Music origin.
    if (nav.url.startsWith("https://music.youtube.com") && !nav.loading && webRef.current) {
      webRef.current.injectJavaScript(READ_CONFIG);
    }
  };

  const handleMessage = async (event: { nativeEvent: { data: string } }) => {
    let payload: any;
    try {
      payload = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }

    if (payload?.type !== "ytcfg" || !payload.loggedIn) return;
    if (submitting.current) return;
    submitting.current = true;
    setStatus("Finishing sign-in…");

    try {
      await connect({
        authUser: payload.authUser ?? "0",
        dataSyncId: payload.dataSyncId ?? "",
        visitorData: payload.visitorData ?? "",
        clientVersion: payload.clientVersion ?? "",
        loggedIn: true,
      });
      router.replace("/(drawer)/(tabs)");
    } catch {
      submitting.current = false;
      setStatus(null);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-black" edges={["top", "bottom"]}>
      <View className="flex-row items-center px-4 py-3">
        <Pressable
          onPress={() => {
            clearError();
            router.back();
          }}
          className="w-10 h-10 items-center justify-center rounded-full bg-zinc-800"
        >
          <BackIcon width={22} height={22} fill="#fff" />
        </Pressable>
        <View className="ml-4">
          <Text className="text-white text-xl font-sans-bold">YouTube Music</Text>
          <Text className="text-zinc-400 text-xs font-sans-regular mt-0.5">
            Sign in to sync your library, liked songs and playlists
          </Text>
        </View>
      </View>

      {error ? (
        <View className="mx-4 mb-2 rounded-xl bg-red-950/60 px-4 py-3">
          <Text className="text-red-200 text-sm font-sans-medium">{error}</Text>
        </View>
      ) : null}

      <View className="flex-1">
        <WebView
          ref={webRef}
          source={{ uri: LOGIN_URL }}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onNavigationStateChange={handleNavigation}
          onMessage={handleMessage}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          domStorageEnabled
          javaScriptEnabled
          userAgent="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
          style={{ flex: 1, backgroundColor: "#000" }}
        />
        {loading ? (
          <View className="absolute inset-0 items-center justify-center bg-black/80">
            <ActivityIndicator size="large" color="#fff" />
          </View>
        ) : null}
      </View>

      {connecting ? (
        <View className="absolute inset-0 items-center justify-center bg-black/85">
          <ActivityIndicator size="large" color="#fff" />
          <Text className="text-white font-sans-medium mt-4">
            {status ?? "Connecting YouTube Music…"}
          </Text>
          <Text className="text-zinc-400 text-xs font-sans-regular mt-1 px-10 text-center">
            Reading your session and storing it encrypted on this device.
          </Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}
