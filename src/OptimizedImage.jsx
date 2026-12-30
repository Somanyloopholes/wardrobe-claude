import { forwardRef } from "react";

export const OptimizedImage = forwardRef(function OptimizedImage({ alt = "", priority = false, loading, decoding = "async", ...props }, ref) {
  return <img ref={ref} alt={alt} loading={loading || (priority ? "eager" : "lazy")} decoding={decoding} {...props} />;
});
