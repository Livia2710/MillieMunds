type Props = { pageNumbers: number[]; currentPage: number; onPageChange: (page: number) => void }

export default function GridMobilePagination({ pageNumbers, currentPage, onPageChange }: Props) {
  if (pageNumbers.length <= 1) return null
  return (
    <div className="flex w-full justify-center overflow-x-auto px-1 md:hidden">
      <div className="flex items-center gap-2">
        {pageNumbers.map((page) => {
          const isActive = currentPage === page
          return (
            <button key={page} type="button" onClick={() => onPageChange(page)} className={`flex h-7 w-7 items-center justify-center border font-title text-xs transition-all ${isActive ? "border-bege-claro bg-bege-claro text-roxo-escuro" : "border-bege-escuro/40 text-bege-medio"}`}>
              {page}
            </button>
          )
        })}
      </div>
    </div>
  )
}
