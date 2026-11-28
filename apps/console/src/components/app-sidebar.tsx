import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@piggy/ui/components/sidebar";
import { useQuery } from "@tanstack/react-query";
import { Link, type LinkProps, useMatchRoute } from "@tanstack/react-router";
import {
  BinocularsIcon,
  BotIcon,
  CalendarDaysIcon,
  ChartLineIcon,
  FlagIcon,
  HistoryIcon,
  HouseIcon,
  InboxIcon,
  LayoutDashboardIcon,
  LibraryIcon,
  LinkIcon,
  ListTodoIcon,
  type LucideIcon,
  SettingsIcon,
  StoreIcon,
  TextSearchIcon,
  WrenchIcon,
} from "lucide-react";
import { useChosenProject } from "../lib/chosen-project.ts";
import { queries } from "../lib/queries.ts";
import { ProjectSwitcher } from "./project-switcher.tsx";

interface NavItem {
  label: string;
  icon: LucideIcon;
  link: LinkProps;
  /** Active only on this exact path, not below it. */
  exact?: boolean;
  /** A count beside it, shown when above zero. */
  count?: number;
}

/** The console's places, in order. */
const places: NavItem[] = [
  { label: "Home", icon: HouseIcon, link: { to: "/" }, exact: true },
  { label: "Tools", icon: WrenchIcon, link: { to: "/tools" } },
  { label: "Runs", icon: HistoryIcon, link: { to: "/runs" } },
  { label: "Watches", icon: BinocularsIcon, link: { to: "/watches" } },
  { label: "Projects", icon: LibraryIcon, link: { to: "/projects" }, exact: true },
  { label: "Tasks", icon: ListTodoIcon, link: { to: "/tasks" } },
  { label: "Agents", icon: BotIcon, link: { to: "/agents" } },
  { label: "Settings", icon: SettingsIcon, link: { to: "/settings" } },
];

function NavMenu({ items }: { items: NavItem[] }) {
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenu>
      {items.map((item) => (
        <SidebarMenuItem key={item.label}>
          <SidebarMenuButton
            tooltip={item.label}
            isActive={Boolean(matchRoute({ ...item.link, fuzzy: !item.exact }))}
            render={<Link {...item.link} onClick={() => setOpenMobile(false)} />}
          >
            <item.icon />
            <span>{item.label}</span>
          </SidebarMenuButton>
          {item.count !== undefined && item.count > 0 && (
            <SidebarMenuBadge>{item.count}</SidebarMenuBadge>
          )}
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

/**
 * shadcn's sidebar: the switcher on top, what waits on the owner first, the
 * chosen project's places, and Piggy's own.
 */
export function AppSidebar() {
  const { project } = useChosenProject();
  const waiting = useQuery(queries.waiting()).data;
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <ProjectSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <NavMenu
              items={[
                {
                  label: "Waiting on you",
                  icon: InboxIcon,
                  link: { to: "/waiting" },
                  count: waiting,
                },
              ]}
            />
          </SidebarGroupContent>
        </SidebarGroup>
        {project && (
          <SidebarGroup>
            <SidebarGroupLabel>{project.name}</SidebarGroupLabel>
            <SidebarGroupContent>
              <NavMenu
                items={[
                  {
                    label: "Overview",
                    icon: LayoutDashboardIcon,
                    link: { to: "/projects/$slug", params: { slug: project.slug } },
                    exact: true,
                  },
                  {
                    label: "Terms",
                    icon: TextSearchIcon,
                    link: { to: "/projects/$slug/terms", params: { slug: project.slug } },
                  },
                  {
                    label: "Listing",
                    icon: StoreIcon,
                    link: { to: "/projects/$slug/listing", params: { slug: project.slug } },
                  },
                  {
                    label: "Links",
                    icon: LinkIcon,
                    link: { to: "/projects/$slug/links", params: { slug: project.slug } },
                  },
                  {
                    label: "Numbers",
                    icon: ChartLineIcon,
                    link: { to: "/projects/$slug/numbers", params: { slug: project.slug } },
                  },
                  {
                    label: "Changes",
                    icon: FlagIcon,
                    link: { to: "/projects/$slug/changes", params: { slug: project.slug } },
                  },
                  {
                    label: "Moments",
                    icon: CalendarDaysIcon,
                    link: { to: "/projects/$slug/moments", params: { slug: project.slug } },
                  },
                ]}
              />
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        <SidebarGroup>
          <SidebarGroupLabel>Piggy</SidebarGroupLabel>
          <SidebarGroupContent>
            <NavMenu items={places} />
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
