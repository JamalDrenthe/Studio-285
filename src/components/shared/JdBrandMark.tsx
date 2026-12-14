/** The studio surfaces are dark. A light surface can opt in without recoloring the artwork. */
export function JdBrandMark() {
  return (
    <span className="jd-brand-mark" role="img" aria-label="Jamal Drenthe">
      <img className="jd-brand-mark-on-dark" src="/jdlogo-dark-transparent.png" width={256} height={162} alt="" />
      <img className="jd-brand-mark-on-light" src="/jdlogo-mark-light.png" width={256} height={162} alt="" />
    </span>
  );
}
