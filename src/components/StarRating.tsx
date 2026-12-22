interface StarRatingProps {
  stars: number;
  maxStars?: number;
  size?: 'sm' | 'md';
}

export function StarRating({ stars, maxStars = 3, size = 'sm' }: StarRatingProps) {
  const px = size === 'md' ? 15 : 12;
  return (
    <span
      className="inline-flex items-center gap-0.5"
      role="img"
      aria-label={`${stars} de ${maxStars} estrelas`}
    >
      {Array.from({ length: maxStars }, (_, idx) => {
        const filled = idx < stars;
        return (
          <svg
            key={idx}
            width={px}
            height={px}
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              d="M8 1.3l1.95 4.1 4.5.62-3.28 3.16.8 4.47L8 11.5l-3.97 2.15.8-4.47L1.55 6.02l4.5-.62L8 1.3z"
              fill={filled ? '#f5a524' : '#121821'}
              stroke={filled ? '#f5a524' : '#3b4c63'}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
          </svg>
        );
      })}
    </span>
  );
}
