import base64
import hashlib
import math
import os
import struct
import subprocess
import sys
import tempfile
import uuid
import zlib

SEED_PASSWORD = "SeedExpert#2027"
DOMAIN = "seed.sharedhub.test"
PSQL = r"C:\Program Files\PostgreSQL\18\bin\psql.exe"
DB = ["-h", "localhost", "-U", "postgres", "-d", "shared_hub_db"]
NS = uuid.UUID("5c1f7a52-6a0e-4c1e-9b2d-3f6f2b7d9e01")
USER_ROLE = "10000000-0000-0000-0000-000000000001"
SERVICE = "HUMAN_VERIFICATION"
TURNAROUND_HOURS = 24  # fixed by ServiceOffering.FixedTurnaroundHours; experts cannot choose it
DOCUMENT_TYPE = "03/TNDN"  # the real bookable form; its experts need CIT, tax finalization or tax advisory

# name, title, company, city, years, fields, fee, capacity, days since approved, bio, highlights
EXPERTS = [
    ("Nguyễn Thu Hà", "Kế toán trưởng", "Văn phòng kế toán độc lập", "Hà Nội", 14,
     ["CORPORATE_INCOME_TAX", "TAX_FINALIZATION", "CORPORATE_ACCOUNTING"], 1_200_000, 6, 120,
     "Hơn 14 năm làm kế toán trưởng cho doanh nghiệp sản xuất, quen quyết toán thuế TNDN và đối chiếu sổ sách.",
     "Rà soát chi phí được trừ\nĐối chiếu phụ lục 03-1A"),
    ("Trần Quốc Bảo", "Chuyên viên tư vấn thuế", "Công ty tư vấn thuế (mẫu)", "TP. Hồ Chí Minh", 9,
     ["TAX_ADVISORY", "CORPORATE_INCOME_TAX"], 900_000, 8, 90,
     "Tư vấn thuế cho doanh nghiệp vừa và nhỏ, tập trung vào ưu đãi thuế và chuyển lỗ.",
     "Ưu đãi thuế TNDN\nChuyển lỗ giữa các năm"),
    ("Lê Minh Châu", "Kiểm toán viên", "Hãng kiểm toán (mẫu)", "Đà Nẵng", 11,
     ["AUDIT", "FINANCIAL_REPORTING", "CORPORATE_INCOME_TAX"], 1_800_000, 4, 200,
     "Kiểm toán báo cáo tài chính nhiều năm, đọc tờ khai quyết toán song song với báo cáo tài chính.",
     "Khớp tờ khai với báo cáo tài chính\nSoát xét trước kiểm toán"),
    ("Phạm Gia Huy", "Kế toán tổng hợp", "Dịch vụ kế toán trọn gói (mẫu)", "Hải Phòng", 6,
     ["CORPORATE_ACCOUNTING", "TAX_FINALIZATION"], 600_000, 10, 45,
     "Làm kế toán tổng hợp cho doanh nghiệp thương mại, hỗ trợ lập và rà soát tờ khai năm.",
     "Doanh nghiệp thương mại\nHồ sơ quyết toán năm đầu"),
    ("Đỗ Khánh Linh", "Chuyên gia thuế doanh nghiệp", "Văn phòng tư vấn (mẫu)", "Hà Nội", 17,
     ["CORPORATE_INCOME_TAX", "TAX_ADVISORY", "AUDIT"], 2_500_000, 3, 300,
     "Từng làm việc trong lĩnh vực thanh tra thuế doanh nghiệp, nay tư vấn độc lập về rủi ro quyết toán.",
     "Rủi ro khi thanh tra\nChi phí không được trừ"),
    ("Vũ Đức Anh", "Kế toán thuế", "Công ty dịch vụ kế toán (mẫu)", "Cần Thơ", 5,
     ["TAX_FINALIZATION", "CORPORATE_INCOME_TAX"], 500_000, 8, 12,
     "Chuyên lập tờ khai thuế cho doanh nghiệp nhỏ ở khu vực miền Tây.",
     "Doanh nghiệp nhỏ\nPhản hồi nhanh"),
    ("Hoàng Mai Anh", "Trưởng nhóm báo cáo tài chính", "Tập đoàn bán lẻ (mẫu)", "TP. Hồ Chí Minh", 12,
     ["FINANCIAL_REPORTING", "CORPORATE_INCOME_TAX", "CORPORATE_ACCOUNTING"], 1_500_000, 5, 150,
     "Phụ trách báo cáo tài chính hợp nhất, thường rà soát chênh lệch giữa lợi nhuận kế toán và thu nhập tính thuế.",
     "Điều chỉnh tăng giảm thu nhập\nDoanh nghiệp bán lẻ"),
    ("Bùi Thành Nam", "Tư vấn thuế", "Văn phòng tư vấn thuế (mẫu)", "Bình Dương", 8,
     ["TAX_ADVISORY", "TAX_FINALIZATION"], 800_000, 6, 5,
     "Hỗ trợ doanh nghiệp trong khu công nghiệp quyết toán thuế và chuẩn bị hồ sơ giải trình.",
     "Doanh nghiệp FDI\nHồ sơ giải trình"),
    ("Ngô Phương Thảo", "Kế toán trưởng", "Doanh nghiệp xây dựng (mẫu)", "Huế", 10,
     ["CORPORATE_ACCOUNTING", "CORPORATE_INCOME_TAX"], 1_000_000, 4, 75,
     "Kế toán trưởng ngành xây dựng, quen doanh thu theo tiến độ và chi phí dở dang.",
     "Ngành xây dựng\nDoanh thu theo tiến độ"),
    ("Đặng Hữu Phúc", "Kiểm toán viên cao cấp", "Hãng kiểm toán (mẫu)", "Hà Nội", 15,
     ["AUDIT", "CORPORATE_INCOME_TAX", "TAX_FINALIZATION"], 2_000_000, 3, 20,
     "Dẫn nhóm kiểm toán nhiều năm, rà soát tờ khai quyết toán trước khi doanh nghiệp nộp.",
     "Soát xét độc lập\nDoanh nghiệp sản xuất"),
    ("Trịnh Ngọc Diệp", "Chuyên viên thuế", "Dịch vụ kế toán (mẫu)", "Nha Trang", 4,
     ["TAX_FINALIZATION", "CORPORATE_INCOME_TAX"], 550_000, 10, 2,
     "Lập và kiểm tra tờ khai quyết toán cho doanh nghiệp du lịch, khách sạn.",
     "Ngành du lịch, khách sạn\nTờ khai năm"),
    ("Lý Hoàng Sơn", "Tư vấn tài chính doanh nghiệp", "Văn phòng tư vấn (mẫu)", "Đồng Nai", 7,
     ["CORPORATE_INCOME_TAX", "FINANCIAL_REPORTING"], 700_000, 6, 30,
     "Tư vấn tài chính và thuế cho doanh nghiệp gia đình chuyển sang mô hình công ty.",
     "Doanh nghiệp gia đình\nChi phí lãi vay"),
]


def sid(kind, n):
    return str(uuid.uuid5(NS, f"{kind}-{n}"))


def password_hash(password):
    """ASP.NET Core Identity v3 format: PBKDF2-HMACSHA512, 100k iterations, 16-byte salt, 32-byte key."""
    salt = os.urandom(16)
    key = hashlib.pbkdf2_hmac("sha512", password.encode(), salt, 100_000, 32)
    return base64.b64encode(b"\x01" + struct.pack(">III", 2, 100_000, 16) + salt + key).decode()


def avatar_png(n, size=256, ss=2):
    """A flat illustrated portrait (no real face), drawn with 2x supersampling and written as PNG."""
    backs = [(233, 222, 205), (210, 226, 218), (222, 214, 232), (238, 214, 200), (205, 220, 232), (236, 228, 196)]
    skins = [(241, 204, 170), (224, 178, 140), (198, 150, 110), (235, 195, 160), (170, 120, 85)]
    hairs = [(40, 30, 25), (70, 45, 30), (25, 25, 30), (110, 70, 40), (60, 50, 45)]
    shirts = [(38, 70, 83), (120, 60, 50), (60, 90, 70), (70, 65, 110), (150, 100, 45), (45, 55, 70)]
    bg, skin, hair, shirt = backs[n % 6], skins[(n * 7) % 5], hairs[(n * 3) % 5], shirts[(n * 5) % 6]
    long_hair, glasses = n % 2 == 1, n % 3 == 0
    W = size * ss
    c = W / 2

    def inside(x, y):
        X, Y = x / W, y / W  # 0..1
        col = bg
        if long_hair and ((X - 0.5) / 0.24) ** 2 + ((Y - 0.47) / 0.3) ** 2 <= 1 and Y > 0.4:
            col = hair
        if ((X - 0.5) / 0.38) ** 2 + ((Y - 1.02) / 0.3) ** 2 <= 1:
            col = shirt
        if abs(X - 0.5) < 0.075 and 0.58 < Y < 0.78:
            col = tuple(int(v * 0.9) for v in skin)
        if ((X - 0.5) / 0.08) ** 2 + ((Y - 0.74) / 0.06) ** 2 <= 1 and Y > 0.72:
            col = tuple(int(v * 0.9) for v in skin)
        if ((X - 0.5) / 0.17) ** 2 + ((Y - 0.44) / 0.2) ** 2 <= 1:
            col = skin
        if ((X - 0.5) / 0.18) ** 2 + ((Y - 0.43) / 0.22) ** 2 <= 1 and Y < 0.32 + 0.06 * (X - 0.42) ** 2 * 20:
            col = hair
        if glasses:
            for gx in (0.435, 0.565):
                d = math.hypot(X - gx, Y - 0.45)
                if 0.036 < d < 0.047:
                    col = (40, 40, 45)
            if abs(Y - 0.45) < 0.005 and 0.47 < X < 0.53:
                col = (40, 40, 45)
        return col

    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    p = inside(x * ss + sx + 0.5, y * ss + sy + 0.5)
                    acc[0] += p[0]; acc[1] += p[1]; acc[2] += p[2]
            row += bytes(v // (ss * ss) for v in acc)
        rows.append(bytes(row))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


def lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def add_sql():
    out = ["BEGIN;"]
    for i, (name, title, company, city, years, fields, fee, cap, days, bio, highlights) in enumerate(EXPERTS, 1):
        user, profile, app, qual, offer = (sid(k, i) for k in ("user", "profile", "app", "qual", "offer"))
        email = f"expert{i:02d}@{DOMAIN}"
        approved = f"now() - interval '{days} days'"
        contract = f"BẢN DEMO · Dữ liệu mẫu tạo bằng script seed, không phải hợp đồng thật.\nBên B: {name}."
        nda = "BẢN DEMO · NDA mẫu cho dữ liệu seed."
        digest = hashlib.sha256((contract + nda).encode()).hexdigest()
        arr = "ARRAY[" + ",".join(lit(f) for f in fields) + "]::text[]"
        out += [
            f"INSERT INTO identity.users (id, email, password_hash, full_name, status, email_verified_at, created_at, updated_at)"
            f" VALUES ({lit(user)}, {lit(email)}, {lit(password_hash(SEED_PASSWORD))}, {lit(name)}, 'ACTIVE', {approved}, {approved}, now())"
            f" ON CONFLICT DO NOTHING;",
            f"INSERT INTO identity.user_roles (user_id, role_id) SELECT {lit(user)}, {lit(USER_ROLE)}"
            f" WHERE NOT EXISTS (SELECT 1 FROM identity.user_roles WHERE user_id = {lit(user)});",
            f"INSERT INTO identity.user_avatar (user_id, content_type, data, updated_at)"
            f" VALUES ({lit(user)}, 'image/png', decode('{avatar_png(i).hex()}', 'hex'), now()) ON CONFLICT DO NOTHING;",
            f"INSERT INTO expert.expert_profile (id, user_id, display_name, years_experience, bio, title, company, location,"
            f" fields, highlights, status, service_status, created_at, updated_at, contact_email, account_status, capacity)"
            f" VALUES ({lit(profile)}, {lit(user)}, {lit(name)}, {years}, {lit(bio)}, {lit(title)}, {lit(company)}, {lit(city)},"
            f" {arr}, {lit(highlights)}, 'ELIGIBLE', 'INACTIVE', {approved}, now(), {lit(email)}, 'ACTIVE', {cap})"
            f" ON CONFLICT DO NOTHING;",
            f"INSERT INTO expert.expert_application (id, expert_profile_id, status, submitted_at, decided_at, created_at, updated_at)"
            f" VALUES ({lit(app)}, {lit(profile)}, 'ELIGIBLE', {approved}, {approved}, {approved}, now()) ON CONFLICT DO NOTHING;",
            f"INSERT INTO expert.expert_service_qualification (id, expert_profile_id, service_code, application_id, status,"
            f" submitted_at, decided_at, created_at, updated_at, accepting_requests)"
            f" VALUES ({lit(qual)}, {lit(profile)}, {lit(SERVICE)}, {lit(app)}, 'APPROVED_FOR_SERVICE', {approved}, {approved},"
            f" {approved}, now(), true) ON CONFLICT DO NOTHING;",
            f"INSERT INTO expert.service_offering (id, expert_profile_id, service_code, fee, turnaround_hours, created_at, updated_at)"
            f" VALUES ({lit(offer)}, {lit(profile)}, {lit(SERVICE)}, {fee}, {TURNAROUND_HOURS}, {approved}, now()) ON CONFLICT DO NOTHING;",
            f"INSERT INTO expert.document_type_offer (expert_profile_id, service_code, document_type, fee, accepting, updated_at)"
            f" VALUES ({lit(profile)}, {lit(SERVICE)}, {lit(DOCUMENT_TYPE)}, {fee}, true, now()) ON CONFLICT DO NOTHING;",
            f'INSERT INTO expert.expert_agreement_demo ("ProfileId", "Version", "UserId", "Email", "Signer", "Contract", "Nda",'
            f' "Digest", "SentAt", "SignedAt", "Method", "Attempts", "Nonce")'
            f" VALUES ({lit(profile)}, 'DEMO-01', {lit(user)}, {lit(email)}, {lit(name)}, {lit(contract)}, {lit(nda)},"
            f" {lit(digest)}, {approved}, {approved}, 'EMAIL_OTP_DEMO', 0, {lit(str(uuid.uuid4()))}) ON CONFLICT DO NOTHING;",
        ]
    out.append("COMMIT;")
    return "\n".join(out)


def remove_sql():
    users = f"(SELECT id FROM identity.users WHERE email LIKE '%@{DOMAIN}')"
    profiles = f"(SELECT id FROM expert.expert_profile WHERE user_id IN {users})"
    return "\n".join([
        "BEGIN;",
        f'DELETE FROM expert.expert_agreement_demo WHERE "ProfileId" IN {profiles};',
        f"DELETE FROM expert.document_type_offer WHERE expert_profile_id IN {profiles};",
        f"DELETE FROM expert.service_offering WHERE expert_profile_id IN {profiles};",
        f"DELETE FROM expert.expert_service_qualification WHERE expert_profile_id IN {profiles};",
        f"DELETE FROM expert.expert_application WHERE expert_profile_id IN {profiles};",
        f"DELETE FROM expert.expert_profile WHERE user_id IN {users};",
        f"DELETE FROM identity.users WHERE email LIKE '%@{DOMAIN}';",
        "COMMIT;",
    ])


if __name__ == "__main__":
    sql = remove_sql() if "--remove" in sys.argv else add_sql()
    with tempfile.NamedTemporaryFile("w", suffix=".sql", delete=False, encoding="utf-8") as f:
        f.write(sql)
    try:
        sys.exit(subprocess.call([PSQL, *DB, "-v", "ON_ERROR_STOP=1", "-q", "-f", f.name]))
    finally:
        os.unlink(f.name)
