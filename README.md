# InkLife 墨生活

A monochrome dashboard for e-readers, with a clock, lunar calendar, pixel pets, weather, photos and RSS news. Built with Node.js and vanilla JavaScript.

**開發預覽版** · 繁體中文 · MIT

讓閒置的電子書閱讀器成為桌上的日曆、相框與晨間報紙。InkLife 在電腦上取得天氣與新聞，閱讀器用瀏覽器顯示黑白看板。試用網頁版無須 SSH 或修改閱讀器韌體。

目前已在桌面 Chrome 測試，並在 Kobo Libra H2O 上確認四頁可開啟。新版縣市選單仍待實機驗證。閱讀器的實體按鍵、休眠喚醒及電子紙刷新尚未整合。使用完整功能時，請保持電腦與服務運作。

## 在電腦上試用

安裝 Node.js 24，開啟終端機執行下列指令。無須安裝 npm 套件。

```sh
git clone https://github.com/jensen0915/InkLife.git
cd InkLife
node server.js
```

在瀏覽器開啟 [本機看板](http://127.0.0.1:8787/)。直接開啟 index.html 只能使用首頁。按 Ctrl+C 停止服務。

## 在閱讀器上試用

1. 將電腦和閱讀器連上同一個可信任的 Wi-Fi，先停止本機預覽。
2. Windows 使用者雙擊 Kobo.cmd，依序輸入電腦及閱讀器的區網 IPv4 位址。其他平台可先設定 INK_HOST 和 INK_DEVICE 再執行 node server.js。
3. 在閱讀器的瀏覽器輸入終端機顯示的網址。若裝置位址變更，請重新啟動服務並更新位址。

服務預設只綁定本機。區網模式使用 HTTP，透過來源 IP 限制存取，沒有帳號登入或加密。僅放入願意讓該裝置讀取的照片，請勿將連接埠轉發到網際網路。

## 四個頁面

| 頁面 | 操作 |
| --- | --- |
| 今日 | 查看時鐘與農曆，切換月份，餵食小貓、小兔或小鳥。重新整理會重設餵食次數。 |
| 天氣 | 查看體感溫度、降雨機率與七日預報。可切換臺灣 22 縣市，每小時更新。首次預設臺北市，選擇會保存於伺服器電腦，所有連線裝置共用。 |
| 相框 | 將 JPG、PNG 放入首次啟動時建立的 photos 資料夾，重新整理後選擇輪播間隔。沒有照片時會顯示三款山景。 |
| 新聞 | 逐頁瀏覽 RSS 標題、閱讀摘要或開啟原文。每 15 分鐘檢查更新。 |

點選頂端頁籤或按 PageUp / PageDown 切換頁面。首頁可用左右方向鍵切換寵物。

## 自訂與資料來源

啟動前可設定環境變數。INK_CITY、INK_LAT、INK_LON 分別指定地名、緯度及經度，請一併設定。INK_RSS 可指定其他 HTTPS RSS 網址。PORT 預設為 8787。

天氣來自 [Open-Meteo](https://open-meteo.com/)，新聞預設來自 [科技新報 RSS](https://technews.tw/feed/)。電腦會向這些來源發送請求並在本機快取近期資料。相片由本機伺服器提供，不會上傳到氣象或新聞服務。

## 授權

InkLife 原始碼採用 [MIT License](LICENSE)。第三方氣象資料、新聞與使用者照片各自適用原來源的授權條款。
