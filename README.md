# Orbit 中繼站（自己架）

手機或另一台電腦在外面時，靠中繼站找到家裡的 Orbit。這份會放在**你自己的 Cloudflare 帳號**，免費方案就夠用，不用買網域，也不用一直開著電腦。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Asrock0206/orbit-relay)

## 誰需要自己架

- 只在家裡同一個網路用：**不用架**。
- 有人給你通行密碼：**不用架**，用 Orbit 預設的中繼站就好。
- 在外面要用、又沒有密碼，或不想跟別人共用額度：照下面架一個。架一次就好，你的電腦和手機都能共用。

## 怎麼架

Orbit 裡也有一樣的步驟：「遠端」→「中繼站」→「教我怎麼架」。

要先有 Cloudflare 和 GitHub 帳號，都是免費的。

1. 按上面的「Deploy to Cloudflare」，登入 Cloudflare，再按「新增 GitHub 連線」。GitHub 會問可以存取哪些倉庫：
   - **剛註冊、還沒有任何倉庫的帳號**：選「All repositories」。
   - **已經有倉庫的帳號**：選「Only select repositories」，隨便選一個公開的就好，不用給全部。
2. 授權完如果跳到「Select a repository（選擇倉庫）」那一頁，不用理它，**回來再按一次「Deploy to Cloudflare」**，這次就會到設定頁。
3. 設定頁只要勾一個，其他都不用改：

   | 欄位 | 怎麼填 |
   |---|---|
   | Git 帳戶 | 選你的 GitHub 帳號 |
   | **建立私人 Git 存放庫** | **建議勾**，別人就不會從 GitHub 看到你有架中繼站。沒勾也能用，裡面沒有密碼 |
   | 專案名稱 | 不用改，保持 `orbit-relay`。這個 Cloudflare 帳號裡已經有同名的才要改，不然可能會蓋掉 |
   | OPEN（瀏覽器翻譯會變成「打開」） | 不用改，保持 `1`，意思是不用密碼 |
   | 建置指令 | 不用填，保持空白 |
   | 部署指令（`npm run deploy`）和下面其他的 | 不用改 |

   按「**部署**」，等一兩分鐘。
4. 出現綠色勾勾，或記錄最後寫著「`✨ Success! Build completed.`」，就是好了。網址在上面的「**概觀**」或「**網域**」那一頁，像 `https://orbit-relay.你的名稱.workers.dev`。
   打開「網址」加 `/m/`，看得到「Orbit 遠端」就成功了。
5. 在有模擬器的電腦：Orbit 多開器 →「遠端」→「中繼站」→「自己架的中繼站」→ 貼上網址（不加 `/m/`）。不用密碼，會直接打開。
6. 配對過的手機和電腦，在家裡同一個網路連一次就會換過來；iPhone 要重新配對。

需要 Orbit 0.18.0 以上。Android App 要 0.17.3 以上。

## 不用 GitHub 的做法

裝好 [Node.js](https://nodejs.org)，下載這個專案（Code → Download ZIP）並解壓縮，在資料夾裡執行：

```
npm install
npx wrangler deploy
```

第一次會打開瀏覽器請你登入 Cloudflare。

## 常見問題

**安全嗎？** 畫面和操作在兩邊之間全程加密，中繼站看不到。知道網址的人可以借用你的額度，但看不到你的畫面，也連不進你的電腦。

**想要密碼？** 在 Cloudflare 打開這個 Worker → Settings → Variables and Secrets，加一個 Secret，名稱 `ADMIN`，內容是自己取的管理密碼（取長一點）。再打開「網址」加 `/admin`，產生通行密碼。

**有用量限制嗎？** 用的是你自己帳號的免費額度。每支手機每天約 2 小時的中繼畫面，額度早上 8 點（台灣時間）重算。直接連線成功時不算。

**跟預設的有什麼不同？** 不用密碼時沒有聊天。

**不要了？** 在 Cloudflare 刪掉這個 Worker，再到 Orbit 的「中繼站」選回「Orbit 的中繼站」。
