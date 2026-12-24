import { redirect } from "next/navigation";

/** Tasks used to have a tab of their own. They are on the main screen now. */
export default function TasksPage() {
  redirect("/");
}
