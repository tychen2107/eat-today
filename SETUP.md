# 今天吃什麼 v1.0.1

## 先試本機

解壓縮後以網頁伺服器開 index.html（例如在這個資料夾執行 `python3 -m http.server 8000`，開 http://localhost:8000）。網站部署後可直接以 Chrome 在 Android 加到主畫面。私人清單可以離線用。雲端的暱稱、清單、揪吃和點餐需要網路。

## Firebase

1. 建立一個新專案，登記 Web App。
2. 在 Authentication 啟用「匿名」和「Google」，Google 登入需要設定專案支援電子郵件。
3. 建立 Cloud Firestore。將附檔 firestore.rules 的完整內容貼到 Firestore「規則」並發布。
4. 在 firebase-config.js 把 null 替換成 Web App 的 firebaseConfig 物件。不要放服務帳號金鑰。
5. 在 Authentication → 設定 → 授權網域，加入 GitHub Pages 的網域，例如 `tychen2107.github.io`。要在 localhost 實測 Google 登入時也請加入 localhost。

菜單先壓縮成單張 JPEG，由 Firestore 儲存。Cloud Storage 和 Google Maps API Key 都不需要。Google 帳號只用於私人清單手動備份，揪吃用獨立匿名身分。

## GitHub Pages

將 ZIP 內的檔案解壓縮上傳到新 repo 的根目錄。Settings → Pages，選 Deploy from a branch，選 main 和 /(root)。完成後用 Pages 網址開啟。包含 art 資料夾及 .nojekyll。

## 實站驗收

用兩個不同瀏覽器測試邀請、共享清單權限、提名、投票、公布結果、菜單和點餐截止。再用 Google 備份、另一裝置還原，確認本機原有店家保留。恢復碼應自行保管，持碼者可取得活動或共享清單的管理權限。建議實測完再正式分享。
