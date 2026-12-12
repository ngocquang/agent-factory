export default function Loading() {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[340px_minmax(0,1fr)]" aria-busy="true">
      <aside className="flex flex-col gap-4 border-b border-line bg-sidebar p-5 lg:h-dvh lg:border-r lg:border-b-0">
        <div className="skeleton h-10 w-48" />
        <div className="skeleton h-9" />
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="skeleton h-20" />
        ))}
      </aside>
      <main className="flex flex-col gap-6 p-5 md:p-8">
        <div className="skeleton h-9 w-72" />
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="skeleton h-[132px]" />
          ))}
        </div>
        <div className="skeleton h-[420px]" />
        <div className="skeleton h-64" />
      </main>
    </div>
  );
}
