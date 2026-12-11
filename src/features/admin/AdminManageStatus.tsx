// ข้อความผลการบันทึก/ข้อผิดพลาด ใช้ร่วมกันใน /admin และ /admin/units (TF-100)
export function AdminManageStatus({ message, error }: { message: string; error: string }) {
  return (
    <>
      {message && (
        <p role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-800">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-700">
          {error}
        </p>
      )}
    </>
  );
}
