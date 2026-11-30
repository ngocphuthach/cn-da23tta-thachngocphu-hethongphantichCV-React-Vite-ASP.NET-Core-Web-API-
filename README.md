# Career Compass — Hệ Thống Phân Tích CV Và Tư Vấn Nghề Nghiệp

Ứng dụng web hỗ trợ ứng viên ngành Công nghệ Thông tin quản lý hồ sơ CV, trích xuất năng lực dựa trên bằng chứng văn bản, tính điểm mức độ phù hợp theo danh mục nghề nghiệp và đối chiếu trực tiếp với yêu cầu tuyển dụng của doanh nghiệp.

---

## Thông Tin Đồ Án

| Thông tin | Chi tiết |
| :--- | :--- |
| **Tên đề tài** | Xây dựng hệ thống phân tích CV và tư vấn nghề nghiệp |
| **Sinh viên thực hiện** | Thạch Ngọc Phú |
| **MSSV** | `110123039` |
| **Lớp** | `DA23TTA` |
| **Giảng viên hướng dẫn** | ThS. Phạm Minh Đương |

---

## 1. Giới Thiệu Và Mục Tiêu Đồ Án

1. **Quản lý và chuẩn hóa hồ sơ CV**: Tiếp nhận file `.PDF`, `.DOCX` (tối đa 5 MB) hoặc biểu mẫu CV nhập tay; lưu trữ và theo dõi lịch sử phân tích qua SQL Server.
2. **Định lượng khách quan dựa trên bằng chứng**: Tách bạch vai trò đọc hiểu văn bản của mô hình ngôn ngữ lớn (LLM) với lớp xác minh trích dẫn và thuật toán tính điểm tại Backend.
3. **Đối chiếu trực tiếp với tin tuyển dụng**: Trích xuất tiêu chí Bắt buộc/Ưu tiên từ JD và đánh giá mức đáp ứng của CV kèm trích dẫn bằng chứng.
4. **Bảo vệ dữ liệu cá nhân và ổn định hệ thống**: Che thông tin liên hệ trước khi gửi ra ngoài, giới hạn ngân sách lời gọi LLM, timeout, retry có kiểm soát và xác thực phân quyền JWT + RBAC.

---

## 2. Chức Năng Hiện Có

- **Xác thực và phân quyền (JWT + RBAC)**: Đăng ký, đăng nhập người dùng và quản trị viên (`User`, `Admin`).
- **Quản lý CV cá nhân**: Tải lên CV `.PDF`/`.DOCX`, tạo CV nhập tay nhiều phiên bản, xem lại và xóa CV.
- **Phân tích định hướng nghề nghiệp (Career Analysis)**:
  - Xử lý bất đồng bộ qua hàng đợi nền (`Pending` -> `Processing` -> `Completed` / `Failed`).
  - Nhận diện kỹ năng thuộc danh mục kèm bằng chứng trích dẫn, phân loại kỹ năng bổ trợ (`otherSkills`) và gợi ý chỉnh sửa CV.
  - Xếp hạng các vị trí nghề nghiệp CNTT, hiển thị biểu đồ Radar top 5 vị trí, điểm mạnh, kỹ năng còn thiếu và lịch sử phân tích.
- **Đối chiếu nhà tuyển dụng (Job Matching)**: So khớp CV với tin tuyển dụng mẫu từ doanh nghiệp hoặc JD dán thủ công; lưu lịch sử đối chiếu.
- **Quản trị hệ thống (Admin)**: Thống kê dashboard, quản lý danh mục nghề nghiệp/kỹ năng và trọng số, nhà tuyển dụng, người dùng, lịch sử phân tích và nhật ký kiểm toán (`AdminCatalogAuditLogs`).

---

## 3. Công Nghệ Sử Dụng

| Thành phần | Công nghệ / Thư viện | Vai trò |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite 8, Recharts, CSS3 | Giao diện SPA người dùng & Admin, trực quan hóa biểu đồ Radar và lịch sử |
| **Backend** | ASP.NET Core Web API (.NET 10), EF Core, JWT, Rate Limiting | Điều phối nghiệp vụ, xác thực RBAC, tính điểm chính thức, hàng đợi xử lý nền |
| **AI Service** | Python 3.12, FastAPI, Pydantic, PyMuPDF, python-docx | Trích xuất văn bản PDF/DOCX, ẩn danh PII, gọi LLM và xác minh bằng chứng |
| **Cơ sở dữ liệu** | Microsoft SQL Server 2022 | Lưu trữ tài khoản, CV, lịch sử phân tích/so khớp, danh mục chuẩn và audit log |
| **Triển khai** | Docker, Docker Compose, Nginx | Đóng gói và vận hành đồng bộ các dịch vụ |

---

## 4. Kiến Trúc Hệ Thống

Career Compass áp dụng mô hình **Hybrid AI Architecture** với 4 dịch vụ (`frontend`, `backend`, `ai-service`, `sqlserver`):

1. **PII Masking & Cô lập dữ liệu**: Trước khi tạo prompt, `ai-service` thay thế email/số điện thoại bằng `[HIDDEN_EMAIL]` / `[HIDDEN_PHONE]` và bọc nội dung CV/JD dưới dạng JSON escape (`<cv-data-json>`, `<untrusted-job-data>`) nhằm hạn chế prompt injection.
2. **Compact Prompt & Simplified Output**: Career Analysis chỉ gửi từ điển kỹ năng rút gọn `{code: name}` và yêu cầu LLM trả JSON 5 khóa (`schemaVersion`, `summary`, `detectedSkills`, `cvImprovements`, `otherSkills`).
3. **Evidence Verification**: AI Service đối chiếu từng đoạn trích dẫn `evidence` theo chuỗi token chuẩn hóa liên tiếp với văn bản CV gốc, kiểm tra ngữ cảnh phủ định, dự định học, kỹ năng của người khác và các cặp công nghệ dễ nhầm lẫn (`Java`/`JavaScript`, `React`/`React Native`, `ASP.NET Core`/`ASP.NET Framework`). Kỹ năng chỉ liệt kê từ khóa thiếu ngữ cảnh dự án được gắn `NotAssessed`.
4. **Backend Scoring (`CareerScoringService`, `JobMatchScoringService`)**: ASP.NET Core là nguồn chân lý duy nhất quyết định điểm tổng, thứ tự `backendRanking`, `careerRecommendations` (`recommendationsSource = "backend"`), và trạng thái thiếu (`Unverified` vs `NotFound`).
5. **Timeout, Retry & Truncation Guard**: `LLMCallBudget` giới hạn tổng số lượt gọi và deadline cho mỗi luồng; phát hiện phản hồi bị cắt cụt qua `finish_reason` (`length`/`MAX_TOKENS`) để fail an toàn, không nhận JSON thiếu dữ liệu.

---

## 5. Thuật Toán Tính Điểm

- **Career Scoring (`weighted-skills-v2`)**:
  - Trọng số kỹ năng lấy từ danh mục Database với `Importance` từ `1` đến `5`:
    - Kỹ năng bắt buộc (`IsRequired = true`): `Importance × 1.0`.
    - Kỹ năng ưu tiên (`IsRequired = false`): `Importance × 0.5`.
  - Chỉ kỹ năng có `evidenceVerified = true` (và không trùng lặp `skillCode`) mới được cộng điểm; `Unverified` và `NotFound` có điểm `0` nhưng vẫn nằm trong tổng trọng số mẫu số.
  - Điểm khớp vị trí nằm trong khoảng `0–100` (`null` nếu tổng trọng số bằng `0`). Thứ tự xếp hạng ưu tiên vị trí thỏa ít nhất một kỹ năng bắt buộc trước vị trí chỉ có điểm kỹ năng ưu tiên.
- **Job Matching (`weighted-job-match-v1`)**:
  - Chia 2 bước gọi LLM độc lập (trích xuất tiêu chí từ JD và đánh giá CV theo từng tiêu chí).
  - Tiêu chí `Required` có trọng số `3`, tiêu chí `Preferred` có trọng số `1`. Backend tính `matchScore` (`0–100`) dựa trên các tiêu chí `Matched` đã xác minh bằng chứng và kiểm tra điều kiện phủ tối thiểu tiêu chí bắt buộc trước khi gán `verdict`.

---

## 6. Cấu Trúc Thư Mục

```text
.
├── frontend/                 # Ứng dụng React + Vite (User UI, Admin UI, Nginx config)
│   └── src/utils/            # Helper chuẩn hóa hiển thị xếp hạng & unit tests
├── backend/                  # ASP.NET Core Web API (.NET 10), Services, EF Core & Migrations
├── backend.Tests/            # xUnit tests cho scoring, bảo mật và tích hợp SQL Server
├── ai-service/               # FastAPI service trích xuất CV, masking PII, LLM client & xác minh
│   └── tests/                # Python unittest suite cho Career Analysis, Job Matching & PII
├── docs/                     # Tài liệu báo cáo đồ án và báo cáo nghiệm thu Phase 1
├── docker-compose.yml        # Định nghĩa 4 service: sqlserver, ai-service, backend, frontend
├── dotnet-tools.json         # Khai báo công cụ dotnet-ef
├── .env.example              # File mẫu biến môi trường (không chứa thông tin bí mật)
├── .gitignore
└── README.md
```

---

## 7. Hướng Dẫn Cấu Hình Biến Môi Trường (`.env`)

Tạo file `.env` tại thư mục gốc từ file mẫu:

```powershell
Copy-Item .env.example .env
```

Điền các giá trị phù hợp cho môi trường local (không commit `.env` lên Git):
- `SA_PASSWORD`: Mật khẩu tài khoản `sa` của SQL Server (tối thiểu 8 ký tự gồm chữ hoa, chữ thường, số và ký tự đặc biệt).
- `MSSQL_PORT`, `MSSQL_PID`: Cổng host (`1433`) và phiên bản SQL Server (`Developer`).
- `JWT_SIGNING_KEY`: Khóa ký JWT (tối thiểu 32 ký tự ngẫu nhiên).
- `INTERNAL_API_KEY`: Khóa nội bộ dùng xác thực giữa Backend và AI Service (`X-Internal-Key`).
- `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`: Cấu hình nhà cung cấp LLM (`openai_compatible` hoặc `gemini`).
- `CORS_ALLOWED_ORIGIN`: `http://localhost:5173`.
- `VITE_API_BASE_URL`: `http://localhost:5000`.

---

## 8. Hướng Dẫn Chạy Bằng Docker Compose

1. Kiểm tra file cấu hình và khởi chạy hệ thống:
   ```powershell
   docker compose config --quiet
   docker compose up -d --build
   ```

2. Chờ container `sqlserver` đạt trạng thái `healthy`, sau đó áp dụng EF Core migrations:
   ```powershell
   dotnet tool restore
   dotnet ef database update --project backend/CvAdvisor.Api.csproj --startup-project backend/CvAdvisor.Api.csproj
   ```

3. Tạo tài khoản Admin đầu tiên (chỉ chạy khi chưa có tài khoản quản trị):
   ```powershell
   docker compose run --rm backend admin-bootstrap
   ```

4. Địa chỉ truy cập:
   - Frontend: `http://localhost:5173`
   - Admin Portal: `http://localhost:5173/admin/login`
   - Backend API: `http://localhost:5000`
   - SQL Server: `localhost,1433` (`ai-service` chỉ giao tiếp nội bộ trong mạng Docker)

---

## 9. Hướng Dẫn Chạy Cục Bộ (Local Development)

1. Khởi chạy SQL Server container: `docker compose up -d sqlserver`.
2. Backend:
   ```powershell
   dotnet ef database update --project backend/CvAdvisor.Api.csproj --startup-project backend/CvAdvisor.Api.csproj
   dotnet run --project backend/CvAdvisor.Api.csproj --launch-profile http
   ```
3. AI Service:
   ```powershell
   cd ai-service
   python -m venv venv
   .\venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   uvicorn main:app --reload --port 8000
   ```
4. Frontend:
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

---

## 10. Hướng Dẫn Kiểm Thử

- **AI Service (Python — 59 unit/API tests)**:
  ```powershell
  $env:PYTHONPATH = "$PWD\ai-service"
  .\ai-service\venv\Scripts\python.exe -m unittest discover -s ai-service/tests -v
  ```
- **Backend (.NET — 37 unit & SQL Server integration tests)**:
  ```powershell
  dotnet build --no-restore backend/CvAdvisor.Api.csproj
  dotnet test --no-restore backend.Tests/CvAdvisor.Api.Tests.csproj
  ```
- **Frontend (3 unit tests, Lint & Build)**:
  ```powershell
  node --test frontend/src/utils/analysisView.test.mjs
  npm --prefix frontend run lint
  npm --prefix frontend run build
  ```

Chi tiết kịch bản kiểm thử, số liệu đo đạc và kết quả nghiệm thu Real LLM được lưu tại [docs/phase-1-validation-report.md](file:///d:/code%20CN/docs/phase-1-validation-report.md) (cùng báo cáo đồ án tại `docs/BAO CAO DO AN CN.docx`).

---

## 11. Các Giới Hạn Hiện Tại

- Chưa hỗ trợ OCR cho CV PDF dạng ảnh scan (chỉ xử lý PDF có lớp text trích xuất được và file `.docx`).
- Kết quả phân tích và điểm khớp chỉ mang tính hỗ trợ tham khảo định hướng nghề nghiệp, phụ thuộc vào chất lượng phản hồi của mô hình LLM được cấu hình.
- Chưa triển khai chấm điểm chất lượng trình bày CV độc lập (`CV Quality Score`) hoặc lộ trình học tập dài hạn (`Career Roadmap`).
- Một số tinh chỉnh giao diện nhỏ (responsive thanh điều hướng Admin ở màn hình 375px và nhãn accessibility của một vài input form) được ghi nhận để xử lý trong giai đoạn hoàn thiện UI.
