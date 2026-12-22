# InkLife Standalone

目標裝置為 Kobo Libra H2O，使用 NickelMenu 啟動本機服務。開發預覽版已在 Libra H2O 韌體 4.38.23852 測試，其他機型仍待驗證。請先備份裝置資料。無須將 Windows 端的 SSH 金鑰或個人設定複製到閱讀器。

## 從原始碼建置

請先取得完整專案。在 PowerShell 7 進入 `standalone` 目錄，使用 Node.js 24 產生內嵌頁面、農曆資料與 TLS 信任憑證，再用 Go 1.24 以上版本編譯。來源介面變更時請重新產生資源。建置時使用 Node.js 的根憑證集合，日後應定期更新並重新建置。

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

安全退出後，在 NickelMenu 選「InkLife」。服務只監聽 127.0.0.1:8787。若選單未更新，請重啟閱讀器。若透過非彈出式瀏覽器開啟後沒有退出選項，可依 NickelMenu 文件在選單設定中加入下列一行。已有相同功能時可略過。

```text
menu_item :browser :返回 Kobo 首頁 :nickel_misc :home
```

## 從舊版升級

1. 如有定時循環，先選「循環 · 停止」。返回首頁並選「關閉 InkLife」或舊版的「關閉獨立版服務」。
2. 備份 `.adds/inklife` 和 `.adds/nm`。更新程式、腳本和對應的選單檔，保留照片、快取、偏好與輪播圖片。
3. 若 `.adds/nm/inklife` 只含舊電腦版網址，或 `.adds/nm/inklife-wifi` 只含舊的 Wi-Fi 常駐開關，可將這些檔案移到選單目錄外。保留 `.adds/nm/inklife-local` 和整個 `.adds/inklife` 程式目錄。
4. 安全退出 USB，再從 NickelMenu 選「InkLife」。原有固定天氣、新聞或月曆圖若要定時更新，請到「休眠設定」重新套用一次。

## 使用與移除

- 農曆支援 1900 至 2100 年。相框從 photos 讀取 JPG 和 PNG，無照片時使用內建山景。
- 天氣及新聞需 Wi-Fi 與正確系統時間。首次成功更新後才能使用本機快取。縣市偏好、快取與相片留在裝置上。
- 休眠設定會產生 1264 × 1680 全螢幕靜態圖。請在 Kobo 休眠設定啟用顯示目前書封與全螢幕書封。休眠期間圖片公開可見，內容要等喚醒後才能更新。
- 移除前先停止定時循環。如使用桌面模式，先切回省電模式並重啟。若要恢復書封，先在休眠設定還原。返回首頁選「關閉 InkLife」，備份後將 `.adds/inklife` 與 `.adds/nm` 中已安裝的 `inklife-local`、`inklife-power`、`inklife-cycle` 移出閱讀器。保留其他選單。

## 電源模式

選用功能。需先安裝 [NickelDBus 0.2.0](https://github.com/shermp/NickelDBus/releases/tag/0.2.0) 和 NickelMenu。將 power.sh 放入 .adds/inklife，inklife-power 放入 .adds/nm。重新開機後先開一次「InkLife」啟動背景服務。

- 省電模式交由 Kobo 管理 Wi-Fi，InkLife 不要求重連。
- 智慧模式允許休眠斷線。服務每 10 秒檢查一次，偵測到至少 3 秒休眠後，若沒有 Wi-Fi 預設路由就要求 Kobo 靜默重連。兩次要求至少相隔 60 秒。開啟中的網頁會嘗試更新已載入的天氣及新聞。
- 桌面模式另外將自動休眠分鐘數和前光設為 0，保留手動休眠。進出桌面模式後請重啟。限設定檔已有 AutoSleepMinutes 和 FrontLightLevel 的裝置。移除前請先切回省電模式並重新開機，以還原先前的兩個值，再移除 .adds/nm/inklife-power。

模式保存在 power.mode。關閉服務或重開機後，需再次開啟獨立版才會偵測喚醒。深度休眠期間不更新資料。

## 每次休眠換一張

在「休眠設定」選依序或隨機，勾選至少兩個主題並套用。依序按畫面列出的順序循環，隨機不連續重複同一主題。每個主題保留一張套用當時的快照，包含選定的相片。一般輪播使用快照。選「跟隨目前寵物」可同步照顧與換裝，定時循環可更新月曆、天氣與新聞。若要換相片，請重新套用。

第一張會立即備妥。獨立版服務在喚醒後偵測至少 3 秒的系統休眠，再離線準備下一張。喚醒後請留約 10 秒再休眠。關機重開後需先啟動獨立版。若有其他來源的休眠圖片，Kobo 可能自行選用它們。套用固定畫面或還原即可停止輪播。

## 定時循環 (Libra H2O 實驗功能)

將 cycle.sh 複製到 .adds/inklife，inklife-cycle 放到 .adds/nm。需要 NickelDBus 和這一版的本機服務。從 NickelMenu 選「循環 · 休眠50分 / 更新3分」後，約 6 秒進入休眠。從下達休眠指令起計 50 分鐘，再喚醒 3 分鐘。原廠韌體可能先進行短暫維護喚醒，實際深度休眠時間較短。

- 使用獨立 RTC1，若已有鬧鐘則不覆寫。僅在原廠休眠畫面、已核對按鍵裝置且時間符合時，送出一次短按電源鍵。測試機為 Libra H2O，其他型號的硬體按鍵與時鐘可能不同。
- 喚醒時請求 Wi-Fi、重開本機 InkLife，更新天氣與新聞快取，依原有輪播選下一張。原有輪播可以更新天氣、新聞、月曆。舊固定圖請先用新版重新套用一次，以辨認主題。連線失敗會保留原有天氣及新聞圖。
- 停止方式為手動喚醒、清醒更新期間觸控或翻頁，或在 NickelMenu 選「循環 · 停止」。低於或等於 15% 時不開始下一輪。重新開機後不自動啟動。循環會使用電力與網路，清醒期間可能顯示個人資訊。
- 短測在 .adds/inklife 執行 sh cycle.sh test，休眠 120 秒、清醒 60 秒，共三輪。用 /tmp/inklife-cycle.log 查時間和 /tmp/inklife.log 查資料更新結果。請勿在測試或循環中途切到 USB 儲存模式。
