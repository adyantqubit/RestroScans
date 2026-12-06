import React, { useContext, useEffect, useState } from "react";
import { getSocialLinks } from '../../services/footerService';
import { mediaUrl } from "../../../../config/config";
import style from "../style/SocialLinks.module.css";
import { useSocialLinksState } from "../../usestate/socialLinksState";
import { GlobalContext } from "../../../../context/Context";
import { hasFeature } from "../../../../plans";

export default function SocialLinks() {
  var { subscribePlan } = useContext(GlobalContext);
  var { socialObjs, setSocialLinkObjs } = useSocialLinksState();
  const socialEnabled = hasFeature(subscribePlan, "social");

  useEffect(() => {
    if (socialEnabled) getSocialData();
  }, [socialEnabled]);

  const getSocialData = async () => {
    var tenant = localStorage.getItem("tenantName");
    const response = await getSocialLinks(tenant);
    if (response && response.msg) {
      setSocialLinkObjs(Array.isArray(response.social) ? response.social : []);
    }
  };

  const links = Array.isArray(socialObjs) ? socialObjs : [];

  return (
    <>
      {socialEnabled && links.length > 0 && (
        <div
          className={style.SocialLinksContaner}
          style={{
            justifyContent: links.length <= 7 ? "center" : "unset",
          }}
        >
          {links.map((socialData, index) => (
            <div id={index} className={style.iconContainer}>
              <a href={socialData.social_media_link} target="_blank">
                {mediaUrl(socialData.social_media_icon) ? <img
                  src={mediaUrl(socialData.social_media_icon)}
                  alt="social link"
                  className={style.socialImg}
                /> : null}
              </a>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
