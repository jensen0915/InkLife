# InkLife Standalone

目標裝置為 Kobo Libra H2O，使用 NickelMenu 啟動本機服務。這是開發預覽版，尚未完成實機驗證。請先備份裝置資料。無須將 Windows 端的 SSH 金鑰或個人設定複製到閱讀器。

## 從原始碼建置

在 Windows PowerShell 進入本目錄，使用 Node.js 24 產生內嵌頁面、農曆資料與 TLS 信任憑證，再用 Go 1.24 以上版本編譯。來源介面變更時請重新產生資源。建置時使用 Node.js 的根憑證集合，日後應定期更新並重新建置。

```powershell
node assets.cjs
go test ./...
$env:GOOS = "linux"
$env:GOARCH = "arm"
$env:GOARM = "7"
$env:CGO_ENABLED = "0"
go build -trimpath -ldflags="-s -w" -o inklife .
```

## 首次安裝

需要已安裝的 [NickelMenu](https://pgaskin.net/NickelMenu/)。確認下列目標路徑未被其他程式使用，保留其他選單與資料。使用 USB 連接閱讀器，在使用者儲存區建立以下結構。保持腳本與選單檔為 LF 換行。

```text
.adds/
  inklife/
    inklife
    start.sh
    photos/
  nm/
    inklife-local
```

安全退出後，在 NickelMenu 選「InkLife 獨立版」。服務只監聽 127.0.0.1:8787。若選單未更新，請重啟閱讀器。若透過非彈出式瀏覽器開啟後沒有退出選項，可依 NickelMenu 文件在選單設定中加入下列一行。已有相同功能時可略過。

```text
menu_item :browser :返回 Kobo 首頁 :nickel_misc :home
```

## 使用與移除

- 農曆支援 1900 至 2100 年。相框從 photos 讀取 JPG 和 PNG，無照片時使用內建山景。
- 天氣及新聞需 Wi-Fi 與正確系統時間。首次成功更新後才能使用本機快取。縣市偏好、快取與相片留在裝置上。
- 休眠設定會產生全螢幕靜態圖。瀏覽器仍有原廠工具列，休眠時不會自動更新圖像。
- 返回 Kobo 首頁後可在 NickelMenu 選「關閉獨立版服務」。移除前如需恢復原廠書封，先在休眠設定還原。停止服務並備份照片後，將 .adds/inklife 和 .adds/nm/inklife-local 移出閱讀器。保留其他檔案。
