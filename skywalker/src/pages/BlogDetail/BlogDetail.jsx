import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Pencil } from "lucide-react";
import { getBlogById, isPublished } from "../../lib/blogStore";
import { getTripById } from "../../lib/tripStore";
import BlogReader from "../../components/BlogReader/BlogReader";
import MoreStories from "../../components/MoreStories/MoreStories";
import VisibilityToggle from "../../components/VisibilityToggle/VisibilityToggle";
import { useAsync } from "../../hooks/useAsync";
import { useAuth } from "../../lib/auth";
import LoadingSpinner from "../../components/LoadingSpinner/LoadingSpinner";
import "./BlogDetail.css";

export default function BlogDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { canEdit } = useAuth();
  // A failed fetch used to leave "Loading blog…" up forever.
  const { data: blog, loading, error, setData: setBlog } = useAsync(() => getBlogById(id), [id]);
  // The trip badge is a nicety: a failed lookup just leaves it off.
  const tripId = blog?.tripId;
  const { data: trip } = useAsync(() => (tripId ? getTripById(tripId) : null), [tripId]);

  if (loading) {
    return <LoadingSpinner fullPage size="lg" label="Loading story…" />;
  }

  if (error || !blog) {
    return (
      <div className="blog-detail-status">
        <p>{error ? "We couldn’t load that story." : "We couldn’t find that story."}</p>
        <Link to="/blogs" className="blog-detail-back-link">
          ← Back to all stories
        </Link>
      </div>
    );
  }

  return (
    <BlogReader
      blog={blog}
      trip={trip}
      // Published stories only: a draft open in the owner's view gets no footer.
      // Keyed by story so moving to another one starts the footer afresh.
      footer={isPublished(blog) ? <MoreStories key={blog.id} blog={blog} trip={trip} /> : null}
      toolbar={
        <div className="story-page-toolbar">
          <button type="button" className="story-page-back" onClick={() => navigate("/blogs")} aria-label="Back to all stories">
            <ArrowLeft size={16} aria-hidden="true" />
            Back
          </button>
          {/* Visibility (its status) and editing are the owner's; readers never see them. */}
          {canEdit && (
            <div className="story-page-owner">
              <VisibilityToggle blog={blog} onChange={setBlog} />
              <Link to={`/blogs/edit/${blog.id}`} className="story-page-edit">
                <Pencil size={15} aria-hidden="true" />
                Edit story
              </Link>
            </div>
          )}
        </div>
      }
    />
  );
}
