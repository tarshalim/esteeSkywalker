import { useId } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, CalendarDays, Luggage, MapPin } from "lucide-react";
import CoverPlaceholder from "../CoverPlaceholder/CoverPlaceholder";
import CountryFlag from "../CountryFlag/CountryFlag";
import { countryNameOf } from "../../lib/flags";
import { formatBlogDate } from "../../lib/dateFilters";
import { realCover } from "../../lib/media";
import "./BlogCard.css";
import WebImage from "../WebImage/WebImage";

/**
 * Long place names wrap (never "…") and step down a little in size so a
 * multi-part name still fits in two or three lines.
 */
const placeFontScale = (place) => {
  const len = place.length;
  if (len <= 24) return "1em";
  if (len <= 40) return "0.93em";
  return "0.86em";
};

/**
 * One story as a photo-first card: the cover fills the top edge to edge
 * (4:3, cropped to fit) with a country chip on it, then the title, the place
 * and the date. The whole card is one link, named by the title and described
 * by the place, date, country and trip. Fades up on scroll, staggered by
 * `delay` seconds.
 *
 * @param {{ blog: object, tripName?: string, delay?: number }} props -
 *   `tripName` shows a small trip label (leave it out on a trip's own page);
 *   `small` loads the 480px cover copy whatever the screen (footers, lists).
 */
export default function BlogCard({ blog, tripName = "", delay = 0, small = false }) {
  const id = useId();
  const titleId = `${id}-title`;
  const factsId = `${id}-facts`;
  const tripId = `${id}-trip`;

  const country = blog.countryName || countryNameOf(blog.countryCode);
  const place = blog.location?.name || country;
  const date = formatBlogDate(blog);

  return (
    <motion.article
      className="blog-card"
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.45, delay, ease: "easeOut" }}
    >
      <Link
        to={`/blogs/${blog.id}`}
        className="blog-card-link"
        aria-labelledby={titleId}
        aria-describedby={tripName ? `${factsId} ${tripId}` : factsId}
      >
        <div className="blog-card-media">
          {realCover(blog.coverImage) ? (
            // Sized to the 4:3 frame so the card never reflows as the image arrives.
            <WebImage src={blog.coverImage} sizes="(max-width: 640px) 50vw, 400px" only={small ? 480 : null} width="400" height="300" loading="lazy" decoding="async" />
          ) : (
            <CoverPlaceholder variant="blog" seed={blog.id} compact />
          )}
          {country && (
            <span className="blog-card-country" aria-hidden="true">
              <CountryFlag code={blog.countryCode} size={16} />
              {country}
            </span>
          )}
        </div>

        <div className="blog-card-body">
          {tripName && (
            <span id={tripId} className="blog-card-trip">
              <Luggage size={12} aria-hidden="true" />
              <span className="sr-only">Part of the trip </span>
              {tripName}
            </span>
          )}
          <h3 id={titleId} className="blog-card-title">
            {blog.title || "Untitled story"}
          </h3>
          <span id={factsId} className="blog-card-facts">
            {place && (
              <span className="blog-card-place">
                <MapPin size={13} aria-hidden="true" />
                <span style={{ fontSize: placeFontScale(place) }}>
                  {place}
                  {country && !place.includes(country) && <span className="sr-only">, {country}</span>}
                </span>
              </span>
            )}
            <span className="blog-card-date">
              <CalendarDays size={13} aria-hidden="true" />
              <span>{date}</span>
              <ArrowRight size={14} className="blog-card-arrow" aria-hidden="true" />
            </span>
          </span>
        </div>
      </Link>
    </motion.article>
  );
}
