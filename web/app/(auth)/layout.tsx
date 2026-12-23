export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // html 和 body 都是 overflow: hidden，内容比屏幕高时要由这一层自己滚动，
  // 不然手机上够不着注册页最下面的按钮。
  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-[var(--background)]">
      <div className="flex min-h-full items-center justify-center px-6 py-10">
        <div className="w-full max-w-[480px]">{children}</div>
      </div>
    </div>
  );
}
